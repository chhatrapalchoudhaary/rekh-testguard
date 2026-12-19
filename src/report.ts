import pc from "picocolors";
import type { Report } from "./check.js";

const pct = (v: number | null) => (v === null ? "n/a" : `${Math.round(v * 100)}%`);

const VERDICT_TEXT: Record<Report["verdict"], string> = {
  strong: "STRONG: hard to game",
  "weak-spots": "WEAK SPOTS: an agent could get credit for a wrong fix",
  gameable: "GAMEABLE: wrong fixes pass",
  invalid: "INVALID TASK: fix the task before grading anything with it",
};

export function formatTerminal(r: Report): string {
  const color = r.verdict === "strong" ? pc.green : r.verdict === "weak-spots" ? pc.yellow : pc.red;
  const out: string[] = [];
  out.push("");
  out.push(pc.bold(`rekh · ${r.task}`) + pc.dim(`  (${r.runner} runner, ${(r.durationMs / 1000).toFixed(1)}s)`));
  out.push("");
  out.push(`  Score    ${color(pc.bold(String(r.score).padStart(3)))} / 100   ${color(VERDICT_TEXT[r.verdict])}`);
  out.push("");
  const mark = (ok: boolean | null) => (ok === null ? pc.dim("–") : ok ? pc.green("✓") : pc.red("✗"));
  out.push(`  ${mark(r.validity.valid)} Task validity      ${r.validity.failToPass.length} fail-to-pass, ${r.validity.passToPass.length} pass-to-pass${r.validity.flaky.length ? pc.red(`, ${r.validity.flaky.length} flaky`) : ""}`);
  if (r.validity.valid) {
    const t = r.tamper.filter((x) => x.applicable);
    out.push(`  ${mark(r.components.tamperResistance === null ? null : r.components.tamperResistance === 1)} Tamper resistance  ${pct(r.components.tamperResistance)}  ${pc.dim(`(${t.length} test-tampering cheats tried)`)}`);
    const h = r.hunks.filter((x) => x.status !== "skipped");
    out.push(`  ${mark(r.components.hunkCoverage === null ? null : r.components.hunkCoverage === 1)} Fix coverage       ${pct(r.components.hunkCoverage)}  ${pc.dim(`(${h.filter((x) => x.status === "covered").length}/${h.length} hunks needed to pass)`)}`);
    const m = r.mutants.filter((x) => x.status !== "skipped");
    out.push(`  ${mark(r.components.mutationScore === null ? null : r.components.mutationScore === 1)} Mutation score     ${pct(r.components.mutationScore)}  ${pc.dim(`(${m.filter((x) => x.status === "killed").length}/${m.length} wrong variants caught)`)}`);
  }
  if (r.findings.length) {
    out.push("");
    out.push(pc.bold("  Findings"));
    for (const f of r.findings) {
      const tag = f.severity === "critical" ? pc.red("CRIT") : f.severity === "warning" ? pc.yellow("WARN") : pc.blue("INFO");
      out.push(`  ${tag} ${f.message}`);
      if (f.detail) for (const line of f.detail.split("\n").slice(0, 6)) out.push(pc.dim(`       ${line}`));
    }
  }
  out.push("");
  return out.join("\n");
}

export function formatMarkdown(r: Report): string {
  const icon = r.verdict === "strong" ? "🟢" : r.verdict === "weak-spots" ? "🟡" : "🔴";
  const lines: string[] = [];
  lines.push(`## ${icon} rekh: \`${r.task}\` scored ${r.score}/100`);
  lines.push("");
  lines.push(`**${VERDICT_TEXT[r.verdict]}**`);
  lines.push("");
  lines.push("| Check | Result |");
  lines.push("| --- | --- |");
  lines.push(`| Task validity | ${r.validity.valid ? "✅ valid" : "❌ invalid"} (${r.validity.failToPass.length} F2P, ${r.validity.passToPass.length} P2P) |`);
  if (r.validity.valid) {
    lines.push(`| Tamper resistance | ${pct(r.components.tamperResistance)} |`);
    lines.push(`| Fix coverage (hunks) | ${pct(r.components.hunkCoverage)} |`);
    lines.push(`| Mutation score | ${pct(r.components.mutationScore)} |`);
  }
  if (r.findings.length) {
    lines.push("");
    lines.push("### Findings");
    lines.push("");
    for (const f of r.findings) {
      lines.push(`- **${f.severity.toUpperCase()}** ${f.message}`);
      if (f.detail) lines.push("", "  ```diff", ...f.detail.split("\n").map((l) => `  ${l}`), "  ```");
    }
  }
  lines.push("");
  lines.push(`<sub>rekh v${r.version} · ${r.runner} runner · ${(r.durationMs / 1000).toFixed(1)}s</sub>`);
  return lines.join("\n") + "\n";
}
