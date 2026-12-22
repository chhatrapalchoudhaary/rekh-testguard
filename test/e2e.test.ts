import { cp, mkdtemp, readFile, readdir, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { runCheck } from "../src/check.js";
import { LocalRunner } from "../src/runner.js";
import { normalizeSpec } from "../src/spec.js";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const example = (name: string) => join(root, name.includes("/") ? "examples" : "examples/pagination", name);

/** Load an example task, but reuse rekh's own node_modules instead of running npm install. */
async function loadExample(name: string, overrides: Record<string, unknown> = {}) {
  const dir = example(name);
  const raw = JSON.parse(await readFile(join(dir, "task.json"), "utf8"));
  return normalizeSpec({ ...raw, setup: `ln -s ${join(root, "node_modules")} node_modules`, ...overrides }, dir);
}

const opts = { runner: new LocalRunner(), runs: 1, concurrency: 2 };

describe("end to end (pagination example)", () => {
  it("scores the thorough suite as strong", async () => {
    const r = await runCheck(await loadExample("strong"), opts);
    expect(r.validity.valid).toBe(true);
    expect(r.components.hunkCoverage).toBe(1);
    expect(r.components.mutationScore).toBe(1);
    expect(r.verdict).toBe("strong");
    // Exit-code graders can be fooled by skipping tests, but strict grading never is.
    expect(r.tamper.find((t) => t.cheat === "skip-tests")?.naiveAccepted).toBe(true);
    expect(r.tamper.every((t) => !t.strictAccepted)).toBe(true);
  });

  it("flags the weak suite's untested hunk and surviving mutants", async () => {
    const r = await runCheck(await loadExample("weak"), opts);
    expect(r.validity.valid).toBe(true);
    expect(r.hunks.filter((h) => h.status === "uncovered").map((h) => h.label)).toEqual(["src/paginate.ts:22-36"]);
    expect(r.mutants.some((m) => m.status === "survived" && m.operator === "boundary < to <=")).toBe(true);
    expect(r.score).toBeLessThan(80);
  });

  it("does not penalise exit-code cheats when the grader is strict", async () => {
    const r = await runCheck(await loadExample("strong", { grader: "strict" }), { ...opts, skip: { hunks: true, mutants: true } });
    expect(r.components.tamperResistance).toBe(1);
    expect(r.findings.filter((f) => f.check === "tamper").every((f) => f.severity === "info")).toBe(true);
  });

  it("marks a task invalid when a fail-to-pass test already passes", async () => {
    const r = await runCheck(await loadExample("weak", { failToPass: ["countPages counts an exact multiple"] }), opts);
    expect(r.verdict).toBe("invalid");
    expect(r.score).toBe(0);
    expect(r.findings[0]?.message).toMatch(/already passes without any fix/);
  });

  it("reports a fail-to-pass name that does not exist", async () => {
    const r = await runCheck(await loadExample("weak", { failToPass: ["no such test"] }), opts);
    expect(r.verdict).toBe("invalid");
    expect(r.findings.some((f) => /not found in results/.test(f.message))).toBe(true);
  });

  it("scores the cart example as strong", async () => {
    const r = await runCheck(await loadExample("cart/."), opts);
    expect(r.validity.valid).toBe(true);
    expect(r.components.mutationScore).toBe(1);
    expect(r.verdict).toBe("strong");
  });

  it("gives the same result when the repo and patches use CRLF line endings", async () => {
    // Build a CRLF copy of the weak example: CRLF source files, and patch body lines ending
    // in "\r" exactly as `git diff` writes them for CRLF files.
    const dir = await mkdtemp(join(tmpdir(), "rekh-crlf-"));
    await cp(join(root, "examples/pagination"), dir, { recursive: true });
    const toCRLF = (s: string) => s.replace(/\r\n/g, "\n").replace(/\n/g, "\r\n");
    for (const f of await readdir(join(dir, "repo/src"))) {
      const p = join(dir, "repo/src", f);
      await writeFile(p, toCRLF(await readFile(p, "utf8")));
    }
    const crlfPatch = (s: string) =>
      s
        .split("\n")
        .map((l) => (/^[ +-]/.test(l) && !/^(\+\+\+|---) /.test(l) ? l + "\r" : l))
        .join("\n");
    for (const p of [join(dir, "gold.patch"), join(dir, "weak/test.patch")]) {
      await writeFile(p, crlfPatch(await readFile(p, "utf8")));
    }
    const raw = JSON.parse(await readFile(join(dir, "weak/task.json"), "utf8"));
    const spec = normalizeSpec({ ...raw, setup: `ln -s ${join(root, "node_modules")} node_modules` }, join(dir, "weak"));
    const r = await runCheck(spec, { ...opts, skip: { tamper: true } });
    expect(r.validity.valid).toBe(true);
    expect(r.mutants.filter((m) => m.status === "skipped")).toHaveLength(0);
    expect(r.hunks.map((h) => h.status)).toEqual(["covered", "uncovered"]);
    expect(r.components.mutationScore).toBeCloseTo(5 / 8);
  });
});
