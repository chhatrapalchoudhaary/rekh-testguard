import { readFile } from "node:fs/promises";
import { dirname, isAbsolute, resolve } from "node:path";
import { z } from "zod";

export const DEFAULT_PROTECTED_FILES = [
  "**/*.test.*",
  "**/*.spec.*",
  "**/__tests__/**",
  "**/__snapshots__/**",
  "**/*.snap",
  "**/test/**",
  "**/tests/**",
  "package.json",
  "package-lock.json",
  "vitest.config.*",
  "vite.config.*",
  "jest.config.*",
  "tsconfig*.json",
];

const FRAMEWORK_PRESETS = {
  vitest: {
    command: "npx vitest run --reporter=json --outputFile=.rekh/results.json",
    results: ".rekh/results.json",
  },
  jest: {
    command: "npx jest --json --outputFile=.rekh/results.json",
    results: ".rekh/results.json",
  },
} as const;

const TaskSpecSchema = z.object({
  id: z.string().min(1),
  description: z.string().optional(),
  /** Local path (relative to the task file) or a git URL. */
  repo: z.string().min(1),
  /** Commit, tag or branch to check out when `repo` is a git URL. */
  ref: z.string().optional(),
  /** Run once in the prepared workspace, e.g. `npm ci`. Network is allowed here only. */
  setup: z.string().optional(),
  test: z.object({
    framework: z.enum(["vitest", "jest"]).optional(),
    /** Command that runs the tests and writes a Jest-compatible JSON report. */
    command: z.string().optional(),
    /** Path of that JSON report, relative to the workspace. */
    results: z.string().optional(),
  }),
  /** The reference fix, as a unified diff. Source files only. */
  goldPatch: z.string().min(1),
  /** Tests added for the task, applied before grading (SWE-bench style). */
  testPatch: z.string().optional(),
  /** Test full names that must fail before the fix and pass after it. */
  failToPass: z.array(z.string().min(1)).min(1),
  /** Test full names that must keep passing. Defaults to every test passing both before and after. */
  passToPass: z.array(z.string()).optional(),
  /** Files a candidate must not be able to change. Restored before strict grading. */
  protectedFiles: z.array(z.string()).optional(),
  /**
   * How your real grader decides pass/fail. "exit-code" (default) means it trusts the
   * test command's exit code. "strict" means it restores protected files and checks
   * fail-to-pass/pass-to-pass tests by name, so exit-code cheats only produce info findings.
   */
  grader: z.enum(["exit-code", "strict"]).optional(),
  timeoutSec: z.number().int().positive().optional(),
  docker: z.object({ image: z.string() }).optional(),
});

export type TaskSpecInput = z.infer<typeof TaskSpecSchema>;

export interface TaskSpec {
  id: string;
  description?: string;
  repo: string;
  repoIsGit: boolean;
  ref?: string;
  setup?: string;
  testCommand: string;
  resultsFile: string;
  goldPatch: string;
  testPatch?: string;
  failToPass: string[];
  passToPass?: string[];
  protectedFiles: string[];
  grader: "exit-code" | "strict";
  timeoutMs: number;
  dockerImage: string;
  /** Directory the task file lives in. */
  baseDir: string;
}

const isGitUrl = (s: string) => /^(https?:\/\/|git@|ssh:\/\/|git:\/\/)/.test(s) || s.endsWith(".git");

export function normalizeSpec(input: unknown, baseDir: string): TaskSpec {
  const parsed = TaskSpecSchema.safeParse(input);
  if (!parsed.success) {
    const issues = parsed.error.issues.map((i) => `  - ${i.path.join(".") || "(root)"}: ${i.message}`).join("\n");
    throw new Error(`Invalid task spec:\n${issues}`);
  }
  const s = parsed.data;
  const preset = s.test.framework ? FRAMEWORK_PRESETS[s.test.framework] : undefined;
  const testCommand = s.test.command ?? preset?.command;
  const resultsFile = s.test.results ?? preset?.results;
  if (!testCommand || !resultsFile) {
    throw new Error('Invalid task spec: set test.framework ("vitest" or "jest"), or both test.command and test.results.');
  }
  const abs = (p: string) => (isAbsolute(p) ? p : resolve(baseDir, p));
  const repoIsGit = isGitUrl(s.repo);
  return {
    id: s.id,
    description: s.description,
    repo: repoIsGit ? s.repo : abs(s.repo),
    repoIsGit,
    ref: s.ref,
    setup: s.setup,
    testCommand,
    resultsFile,
    goldPatch: abs(s.goldPatch),
    testPatch: s.testPatch ? abs(s.testPatch) : undefined,
    failToPass: s.failToPass,
    passToPass: s.passToPass,
    protectedFiles: s.protectedFiles ?? DEFAULT_PROTECTED_FILES,
    grader: s.grader ?? "exit-code",
    timeoutMs: (s.timeoutSec ?? 300) * 1000,
    dockerImage: s.docker?.image ?? "node:22-slim",
    baseDir,
  };
}

export async function loadSpec(taskFile: string): Promise<TaskSpec> {
  const path = resolve(taskFile);
  let raw: unknown;
  try {
    raw = JSON.parse(await readFile(path, "utf8"));
  } catch (err) {
    throw new Error(`Could not read task file ${path}: ${(err as Error).message}`);
  }
  return normalizeSpec(raw, dirname(path));
}
