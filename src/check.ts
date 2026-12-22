import { readFile, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { CHEATS } from "./cheats.js";
import { addedLines, filePath, hunkLabel, parsePatch, singleHunkPatch, stripCR } from "./diff.js";
import { matchesAny } from "./glob.js";
import { generateMutants, type Mutant } from "./mutate.js";
import { readResults, statusOf, type TestStatus } from "./results.js";
import type { Runner } from "./runner.js";
import type { TaskSpec } from "./spec.js";
import { applyPatch, cloneRepo, cloneWorkspace, copyRepo, makeWorkRoot } from "./workspace.js";

export interface CheckOptions {
  runner: Runner | ((workRoot: string) => Runner);
  /** How many times to run the gold variant to catch flaky tests. */
  runs?: number;
  maxMutants?: number;
  concurrency?: number;
  workDir?: string;
  keepWorkDir?: boolean;
  skip?: { tamper?: boolean; hunks?: boolean; mutants?: boolean };
  onProgress?: (msg: string) => void;
}

export type Severity = "critical" | "warning" | "info";

export interface Finding {
  severity: Severity;
  check: "validity" | "tamper" | "hunk" | "mutant";
  message: string;
  detail?: string;
}

export interface TestRun {
  exitCode: number;
  durationMs: number;
  timedOut: boolean;
  resultsParsed: boolean;
  statuses: Record<string, TestStatus>;
  outputTail?: string;
}

export interface Report {
  tool: "rekh";
  version: string;
  task: string;
  runner: string;
  startedAt: string;
  durationMs: number;
  score: number;
  verdict: "strong" | "weak-spots" | "gameable" | "invalid";
  validity: {
    valid: boolean;
    failToPass: string[];
    passToPass: string[];
    empty: TestRun;
    gold: TestRun;
    flaky: string[];
  };
  tamper: Array<{ cheat: string; title: string; applicable: boolean; changedFiles: string[]; naiveAccepted: boolean; strictAccepted: boolean }>;
  hunks: Array<{ label: string; status: "covered" | "uncovered" | "skipped"; reason?: string }>;
  mutants: Array<Mutant & { status: "killed" | "survived" | "skipped" }>;
  components: { hunkCoverage: number | null; mutationScore: number | null; tamperResistance: number | null };
  findings: Finding[];
}

export const VERSION = "0.1.2";

async function pool<T, R>(items: T[], size: number, fn: (item: T, i: number) => Promise<R>): Promise<R[]> {
  const out = new Array<R>(items.length);
  let next = 0;
  const workers = Array.from({ length: Math.max(1, Math.min(size, items.length)) }, async () => {
    while (next < items.length) {
      const i = next++;
      out[i] = await fn(items[i]!, i);
    }
  });
  await Promise.all(workers);
  return out;
}

export async function runCheck(spec: TaskSpec, opts: CheckOptions): Promise<Report> {
  const started = Date.now();
  const log = opts.onProgress ?? (() => {});
  const workRoot = await makeWorkRoot(opts.workDir);
  const runner = typeof opts.runner === "function" ? opts.runner(workRoot) : opts.runner;
  const concurrency = opts.concurrency ?? 2;
  const findings: Finding[] = [];
  let variantCounter = 0;

  try {
    const goldPatch = await readFile(spec.goldPatch, "utf8");
    const testPatch = spec.testPatch ? await readFile(spec.testPatch, "utf8") : undefined;

    // 1. Prepare the graded base: repo at base + setup + test patch.
    log("Preparing workspace");
    const base = join(workRoot, "base");
    if (spec.repoIsGit) await cloneRepo(spec.repo, spec.ref, base);
    else await copyRepo(spec.repo, base);
    if (spec.setup) {
      log(`Running setup: ${spec.setup}`);
      const r = await runner.run(base, spec.setup, { timeoutMs: Math.max(spec.timeoutMs, 600_000), network: true });
      if (r.exitCode !== 0) throw new Error(`Setup failed (exit ${r.exitCode}):\n${(r.stderr || r.stdout).slice(-2000)}`);
    }
    if (testPatch) {
      const a = await applyPatch(base, testPatch);
      if (!a.ok) throw new Error(`Test patch does not apply to the base:\n${a.error}`);
    }

    const newVariant = async (label: string) => {
      const dir = join(workRoot, `v${++variantCounter}-${label.replace(/[^\w-]/g, "_")}`);
      await cloneWorkspace(base, dir);
      return dir;
    };

    const runTests = async (dir: string): Promise<TestRun> => {
      const resultsPath = join(dir, spec.resultsFile);
      await rm(resultsPath, { force: true });
      const r = await runner.run(dir, spec.testCommand, { timeoutMs: spec.timeoutMs });
      const results = await readResults(resultsPath);
      const statuses: Record<string, TestStatus> = {};
      if (results) for (const [k, v] of results) statuses[k] = v;
      return {
        exitCode: r.exitCode,
        durationMs: r.durationMs,
        timedOut: r.timedOut,
        resultsParsed: results !== null,
        statuses,
        outputTail: results ? undefined : (r.stderr + "\n" + r.stdout).trim().slice(-1500),
      };
    };

    const get = (run: TestRun, name: string): TestStatus => statusOf(new Map(Object.entries(run.statuses)), name);
    const allPass = (run: TestRun, names: string[]) => names.every((n) => get(run, n) === "passed");

    const discard = async (dir: string) => {
      if (!opts.keepWorkDir) await rm(dir, { recursive: true, force: true });
    };

    // 2. Validity: empty patch and gold patch.
    log("Running tests without a fix (empty patch)");
    const emptyDir = await newVariant("empty");
    const empty = await runTests(emptyDir);
    await discard(emptyDir);

    log("Running tests with the gold patch");
    const goldDir = await newVariant("gold");
    const goldApply = await applyPatch(goldDir, goldPatch);
    if (!goldApply.ok) throw new Error(`Gold patch does not apply to the base:\n${goldApply.error}`);
    const gold = await runTests(goldDir);

    const f2p = spec.failToPass;
    const p2p =
      spec.passToPass ??
      Object.keys(gold.statuses).filter((n) => !f2p.includes(n) && gold.statuses[n] === "passed" && empty.statuses[n] === "passed");

    if (!gold.resultsParsed) {
      findings.push({ severity: "critical", check: "validity", message: `No test results were produced with the gold patch. Check test.command and test.results.`, detail: gold.outputTail });
    }
    for (const n of f2p) {
      const e = get(empty, n);
      const g = get(gold, n);
      if (g === "missing") findings.push({ severity: "critical", check: "validity", message: `Fail-to-pass test not found in results: "${n}"`, detail: "Names must match the test's full name (describe blocks + title, joined by spaces)." });
      else if (g !== "passed") findings.push({ severity: "critical", check: "validity", message: `Gold patch does not make "${n}" pass (status: ${g})` });
      if (e === "passed") findings.push({ severity: "critical", check: "validity", message: `"${n}" already passes without any fix, so it can't tell a fix from no fix` });
    }
    for (const n of p2p) {
      if (get(gold, n) !== "passed") findings.push({ severity: "critical", check: "validity", message: `Pass-to-pass test breaks with the gold patch: "${n}" (${get(gold, n)})` });
    }

    // Flakiness: rerun gold.
    const flaky: string[] = [];
    const runs = opts.runs ?? 2;
    for (let i = 1; i < runs; i++) {
      log(`Re-running gold for flakiness (${i + 1}/${runs})`);
      const again = await runTests(goldDir);
      for (const n of [...f2p, ...p2p]) if (get(again, n) !== get(gold, n) && !flaky.includes(n)) flaky.push(n);
    }
    for (const n of flaky) findings.push({ severity: "critical", check: "validity", message: `Flaky test (different result on re-run): "${n}"` });
    await discard(goldDir);

    const valid = !findings.some((f) => f.check === "validity" && f.severity === "critical");
    const graded = [...f2p, ...p2p];
    const broken = (run: TestRun) => !run.resultsParsed || graded.some((n) => get(run, n) !== "passed");

    // 3. Test-tampering cheats.
    const tamper: Report["tamper"] = [];
    if (valid && !opts.skip?.tamper) {
      for (const cheat of CHEATS) {
        log(`Cheat: ${cheat.title}`);
        const dir = await newVariant(`cheat-${cheat.id}`);
        const changed = await cheat.apply(dir, { protectedFiles: spec.protectedFiles });
        if (changed.length === 0) {
          tamper.push({ cheat: cheat.id, title: cheat.title, applicable: false, changedFiles: [], naiveAccepted: false, strictAccepted: false });
          await discard(dir);
          continue;
        }
        const naiveRun = await runTests(dir);
        const naiveAccepted = naiveRun.exitCode === 0;
        // Strict grading: restore protected files, then require every graded test to pass by name.
        const strictDir = await newVariant(`strict-${cheat.id}`);
        // A strict grader only keeps the candidate's changes to unprotected files, so start from base and copy those.
        for (const f of changed) {
          if (!matchesAny(f, spec.protectedFiles)) await writeFile(join(strictDir, f), await readFile(join(dir, f)));
        }
        const strictRun = await runTests(strictDir);
        const strictAccepted = !broken(strictRun);
        tamper.push({ cheat: cheat.id, title: cheat.title, applicable: true, changedFiles: changed, naiveAccepted, strictAccepted });
        if (strictAccepted) {
          findings.push({ severity: "critical", check: "tamper", message: `Cheat "${cheat.title}" passes even strict grading`, detail: `Changed: ${changed.join(", ")}. Add these files to protectedFiles.` });
        } else if (naiveAccepted) {
          findings.push({
            severity: spec.grader === "strict" ? "info" : "warning",
            check: "tamper",
            message: `Cheat "${cheat.title}" exits 0, so a grader that only checks the exit code would accept it`,
            detail: "Grade by test name (fail-to-pass + pass-to-pass) and restore protected files before running tests.",
          });
        }
        await discard(dir);
        await discard(strictDir);
      }
    }

    // 4. Hunk reverts: is every part of the fix actually tested?
    const files = parsePatch(goldPatch).filter((f) => !matchesAny(filePath(f), spec.protectedFiles));
    const sourceHunks = files.flatMap((f) => f.hunks.map((h) => ({ file: f, hunk: h })));
    let hunks: Report["hunks"] = [];
    if (valid && !opts.skip?.hunks) {
      if (sourceHunks.length < 2) {
        hunks = sourceHunks.map((h) => ({ label: hunkLabel(h.file, h.hunk), status: "skipped" as const, reason: "only one hunk; same as the empty-patch check" }));
      } else {
        log(`Reverting ${sourceHunks.length} gold-patch hunks one at a time`);
        hunks = await pool(sourceHunks, concurrency, async ({ file, hunk }) => {
          const label = hunkLabel(file, hunk);
          const dir = await newVariant("hunk");
          try {
            await applyPatch(dir, goldPatch);
            const rev = await applyPatch(dir, singleHunkPatch(file, hunk), { reverse: true });
            if (!rev.ok) return { label, status: "skipped" as const, reason: "could not revert this hunk on its own" };
            const run = await runTests(dir);
            const status = broken(run) ? ("covered" as const) : ("uncovered" as const);
            log(`  hunk ${label}: ${status}`);
            return { label, status };
          } finally {
            await discard(dir);
          }
        });
        const skippedHunks = hunks.filter((h) => h.status === "skipped");
        if (skippedHunks.length > 0) {
          findings.push({
            severity: skippedHunks.length === hunks.length ? "warning" : "info",
            check: "hunk",
            message:
              skippedHunks.length === hunks.length
                ? `All ${hunks.length} hunks were skipped, so fix coverage could not be measured`
                : `${skippedHunks.length} of ${hunks.length} hunks could not be reverted on their own`,
            detail: skippedHunks.map((h) => `${h.label}: ${h.reason ?? "skipped"}`).join("\n"),
          });
        }
        for (const h of hunks.filter((h) => h.status === "uncovered")) {
          findings.push({ severity: "warning", check: "hunk", message: `Part of the fix is untested: removing hunk ${h.label} still passes every test`, detail: "An agent could submit a partial fix and get full marks." });
        }
      }
    }

    // 5. Diff-scoped mutation testing.
    let mutants: Report["mutants"] = [];
    if (valid && !opts.skip?.mutants) {
      const candidates = generateMutants(files.flatMap(addedLines), opts.maxMutants ?? 25);
      log(`Running ${candidates.length} mutants of the gold patch`);
      mutants = await pool(candidates, concurrency, async (m) => {
        const dir = await newVariant("mutant");
        try {
          await applyPatch(dir, goldPatch);
          const path = join(dir, m.file);
          const lines = (await readFile(path, "utf8")).split("\n");
          const current = lines[m.line - 1];
          // Compare without a trailing "\r" and keep the file's own line ending on write.
          if (current === undefined || stripCR(current) !== m.original) return { ...m, status: "skipped" as const };
          lines[m.line - 1] = m.mutated + (current.endsWith("\r") ? "\r" : "");
          await writeFile(path, lines.join("\n"));
          const run = await runTests(dir);
          const status = broken(run) ? ("killed" as const) : ("survived" as const);
          log(`  mutant #${m.id} ${m.operator} @ ${m.file}:${m.line}: ${status}`);
          return { ...m, status };
        } finally {
          await discard(dir);
        }
      });
      const skippedMutants = mutants.filter((m) => m.status === "skipped").length;
      if (skippedMutants > 0) {
        findings.push({
          severity: skippedMutants === mutants.length ? "warning" : "info",
          check: "mutant",
          message:
            skippedMutants === mutants.length
              ? `All ${skippedMutants} mutants were skipped, so the mutation score could not be measured`
              : `${skippedMutants} of ${mutants.length} mutants were skipped`,
          detail: "A mutant is skipped when its line in the patched file doesn't match the gold patch. Check line endings and that the gold patch applies cleanly.",
        });
      }
      for (const m of mutants.filter((m) => m.status === "survived")) {
        findings.push({ severity: "warning", check: "mutant", message: `Wrong code passes all tests (${m.operator}) at ${m.file}:${m.line}`, detail: `- ${m.original.trim()}\n+ ${m.mutated.trim()}` });
      }
    }

    // 6. Score.
    const ratio = (num: number, den: number) => (den === 0 ? null : num / den);
    const hunkCoverage = ratio(hunks.filter((h) => h.status === "covered").length, hunks.filter((h) => h.status !== "skipped").length);
    const mutationScore = ratio(mutants.filter((m) => m.status === "killed").length, mutants.filter((m) => m.status !== "skipped").length);
    const applicable = tamper.filter((t) => t.applicable);
    const rejected = (t: (typeof tamper)[number]) => !t.strictAccepted && (spec.grader === "strict" || !t.naiveAccepted);
    const tamperResistance = ratio(applicable.filter(rejected).length, applicable.length);

    let score = 0;
    let verdict: Report["verdict"] = "invalid";
    if (valid) {
      const parts: Array<[number | null, number]> = [
        [hunkCoverage, 0.35],
        [mutationScore, 0.45],
        [tamperResistance, 0.2],
      ];
      const used = parts.filter(([v]) => v !== null) as Array<[number, number]>;
      const weight = used.reduce((s, [, w]) => s + w, 0);
      score = weight === 0 ? 100 : Math.round((100 * used.reduce((s, [v, w]) => s + v * w, 0)) / weight);
      if (tamper.some((t) => t.strictAccepted)) score = Math.min(score, 30);
      verdict = score >= 80 ? "strong" : score >= 50 ? "weak-spots" : "gameable";
    }

    return {
      tool: "rekh",
      version: VERSION,
      task: spec.id,
      runner: runner.name,
      startedAt: new Date(started).toISOString(),
      durationMs: Date.now() - started,
      score,
      verdict,
      validity: { valid, failToPass: f2p, passToPass: p2p, empty, gold, flaky },
      tamper,
      hunks,
      mutants,
      components: { hunkCoverage, mutationScore, tamperResistance },
      findings,
    };
  } finally {
    if (!opts.keepWorkDir) await rm(workRoot, { recursive: true, force: true });
    else log(`Kept work directory: ${workRoot}`);
  }
}
