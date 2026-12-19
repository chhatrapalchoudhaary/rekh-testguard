#!/usr/bin/env node
import { existsSync } from "node:fs";
import { writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { Command, Option } from "commander";
import pc from "picocolors";
import { runCheck, VERSION } from "./check.js";
import { formatMarkdown, formatTerminal } from "./report.js";
import { DockerRunner, LocalRunner } from "./runner.js";
import { loadSpec } from "./spec.js";

const TEMPLATE = {
  id: "my-task",
  description: "What the agent is asked to fix",
  repo: ".",
  setup: "npm ci",
  test: { framework: "vitest" },
  goldPatch: "gold.patch",
  testPatch: "test.patch",
  failToPass: ["describe block test title"],
};

const program = new Command();
program
  .name("rekh")
  .description("Find out if a coding agent could game your test suite.")
  .version(VERSION);

program
  .command("check")
  .description("Check a task: is it valid, and could a wrong or tampered fix still pass?")
  .argument("<task>", "path to a task JSON file")
  .addOption(new Option("-r, --runner <runner>", "where to run tests").choices(["auto", "docker", "local"]).default("auto"))
  .option("--runs <n>", "runs of the gold patch, to catch flaky tests", (v) => Number(v), 2)
  .option("--max-mutants <n>", "maximum mutants to try", (v) => Number(v), 25)
  .option("-c, --concurrency <n>", "variants to run in parallel", (v) => Number(v), 2)
  .option("--skip <checks>", "comma-separated: tamper,hunks,mutants")
  .option("--json <file>", "write the full report as JSON")
  .option("--md <file>", "write a Markdown summary (good for PR comments)")
  .option("--min-score <n>", "exit with code 1 if the score is below this", (v) => Number(v))
  .option("--work-dir <dir>", "parent directory for temporary workspaces")
  .option("--keep", "keep temporary workspaces for debugging")
  .option("-q, --quiet", "no progress output")
  .action(async (taskFile: string, o) => {
    try {
      const spec = await loadSpec(taskFile);
      let runnerName: "docker" | "local" = o.runner === "auto" ? ((await DockerRunner.available()) ? "docker" : "local") : o.runner;
      if (runnerName === "docker" && !(await DockerRunner.available())) {
        throw new Error("Docker is not available. Start Docker, or use --runner local.");
      }
      if (o.runner === "auto" && runnerName === "local" && !o.quiet) {
        process.stderr.write(pc.yellow("Docker not found, running tests locally (not isolated). Use --runner docker for isolation.\n"));
      }
      const skip = new Set(String(o.skip ?? "").split(",").map((s: string) => s.trim()).filter(Boolean));
      const report = await runCheck(spec, {
        runner: runnerName === "docker" ? (root) => new DockerRunner(spec.dockerImage, root) : new LocalRunner(),
        runs: o.runs,
        maxMutants: o.maxMutants,
        concurrency: o.concurrency,
        workDir: o.workDir ? resolve(o.workDir) : undefined,
        keepWorkDir: Boolean(o.keep),
        skip: { tamper: skip.has("tamper"), hunks: skip.has("hunks"), mutants: skip.has("mutants") },
        onProgress: o.quiet ? undefined : (m) => process.stderr.write(pc.dim(`· ${m}\n`)),
      });
      process.stdout.write(formatTerminal(report) + "\n");
      if (o.json) await writeFile(o.json, JSON.stringify(report, null, 2) + "\n");
      if (o.md) await writeFile(o.md, formatMarkdown(report));
      if (process.env.GITHUB_STEP_SUMMARY) await writeFile(process.env.GITHUB_STEP_SUMMARY, formatMarkdown(report), { flag: "a" });
      if (report.verdict === "invalid") process.exitCode = 2;
      else if (typeof o.minScore === "number" && report.score < o.minScore) process.exitCode = 1;
    } catch (err) {
      process.stderr.write(pc.red(`rekh: ${(err as Error).message}\n`));
      process.exitCode = 2;
    }
  });

program
  .command("init")
  .description("Write a starter task file")
  .argument("[file]", "where to write it", "rekh.task.json")
  .action(async (file: string) => {
    if (existsSync(file)) {
      process.stderr.write(pc.red(`rekh: ${file} already exists\n`));
      process.exitCode = 2;
      return;
    }
    await writeFile(file, JSON.stringify(TEMPLATE, null, 2) + "\n");
    process.stdout.write(`Wrote ${file}. Fill in goldPatch, testPatch and failToPass, then run: rekh check ${file}\n`);
  });

program.parseAsync();
