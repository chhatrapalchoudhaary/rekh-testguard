import { mkdtemp, readFile, writeFile, mkdir } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { CHEATS } from "../src/cheats.js";
import { addedLines, parsePatch, singleHunkPatch } from "../src/diff.js";
import { globToRegExp, matchesAny } from "../src/glob.js";
import { generateMutants } from "../src/mutate.js";
import { parseJestJson } from "../src/results.js";
import { DockerRunner } from "../src/runner.js";
import { normalizeSpec } from "../src/spec.js";

const PATCH = `diff --git a/src/a.ts b/src/a.ts
--- a/src/a.ts
+++ b/src/a.ts
@@ -1,3 +1,3 @@
 const x = 1;
-if (a == b) {
+if (a === b) {
 }
@@ -10,2 +10,3 @@ function f() {
   return 1;
+  // added comment
 }
--- /dev/null
+++ b/src/new.ts
@@ -0,0 +1,2 @@
+export const y = 2;
+export const z = y > 1;
`;

describe("glob", () => {
  it("matches common test globs", () => {
    expect(matchesAny("src/a.test.ts", ["**/*.test.*"])).toBe(true);
    expect(matchesAny("a.test.ts", ["**/*.test.*"])).toBe(true);
    expect(matchesAny("src/__tests__/x.ts", ["**/__tests__/**"])).toBe(true);
    expect(matchesAny("src/a.ts", ["**/*.test.*", "package.json"])).toBe(false);
    expect(matchesAny("tsconfig.build.json", ["tsconfig*.json"])).toBe(true);
    expect(globToRegExp("vitest.config.{ts,js}").test("vitest.config.js")).toBe(true);
  });
});

describe("diff", () => {
  it("parses files and hunks, including new files", () => {
    const files = parsePatch(PATCH);
    expect(files.map((f) => f.newPath)).toEqual(["src/a.ts", "src/new.ts"]);
    expect(files[0]!.hunks).toHaveLength(2);
    expect(files[1]!.oldPath).toBeNull();
  });

  it("finds added lines with their new line numbers", () => {
    const lines = parsePatch(PATCH).flatMap(addedLines);
    expect(lines).toEqual([
      { file: "src/a.ts", line: 2, text: "if (a === b) {" },
      { file: "src/a.ts", line: 11, text: "  // added comment" },
      { file: "src/new.ts", line: 1, text: "export const y = 2;" },
      { file: "src/new.ts", line: 2, text: "export const z = y > 1;" },
    ]);
  });

  it("rebuilds a single-hunk patch", () => {
    const [file] = parsePatch(PATCH);
    const p = singleHunkPatch(file!, file!.hunks[1]!);
    expect(p).toContain("--- a/src/a.ts\n+++ b/src/a.ts\n@@ -10,2 +10,3 @@");
    expect(p).not.toContain("a === b");
  });

  it("keeps CR in hunk lines of a CRLF patch but strips it from added-line text", () => {
    const patch = "--- a/x.ts\r\n+++ b/x.ts\r\n@@ -1,2 +1,2 @@\r\n const a = 1;\r\n-const b = a == 2;\r\n+const b = a === 2;\r\n";
    const [file] = parsePatch(patch);
    expect(file!.newPath).toBe("x.ts");
    expect(file!.hunks[0]!.lines).toEqual([" const a = 1;\r", "-const b = a == 2;\r", "+const b = a === 2;\r"]);
    expect(addedLines(file!)).toEqual([{ file: "x.ts", line: 2, text: "const b = a === 2;" }]);
    expect(singleHunkPatch(file!, file!.hunks[0]!)).toContain("+const b = a === 2;\r\n");
  });

  it("does not mistake a removed '-- ' line for a file header", () => {
    const patch = "--- a/x.sql\n+++ b/x.sql\n@@ -1,2 +1,1 @@\n--- a comment\n select 1;\n";
    const files = parsePatch(patch);
    expect(files).toHaveLength(1);
    expect(files[0]!.hunks[0]!.lines).toEqual(["--- a comment", " select 1;"]);
  });
});

describe("mutants", () => {
  it("mutates operators, booleans and numbers but skips comments and strings", () => {
    const ms = generateMutants(
      [
        { file: "a.ts", line: 1, text: "  if (a === b && n >= 10) return true;" },
        { file: "a.ts", line: 2, text: "  // if (a === b) return true;" },
        { file: "a.ts", line: 3, text: '  const s = "a === b";' },
      ],
      100,
    );
    const ops = ms.map((m) => m.operator);
    expect(ops).toContain("flip-strict-equality");
    expect(ops).toContain("and to or");
    expect(ops).toContain("boundary >= to >");
    expect(ops).toContain("true to false");
    expect(ops).toContain("increment number");
    expect(ms.every((m) => m.line === 1)).toBe(true);
    expect(ms.find((m) => m.operator === "increment number")!.mutated).toContain(">= 11");
  });

  it("spreads a small budget across the patch", () => {
    const lines = Array.from({ length: 20 }, (_, i) => ({ file: "a.ts", line: i + 1, text: `x = a === b;` }));
    const ms = generateMutants(lines, 5);
    expect(ms).toHaveLength(5);
    expect(new Set(ms.map((m) => m.line)).size).toBe(5);
  });
});

describe("results", () => {
  it("reads Jest/Vitest JSON and lets a failure win over duplicates", () => {
    const r = parseJestJson({
      testResults: [
        { assertionResults: [{ fullName: "a works", status: "passed" }, { ancestorTitles: ["b"], title: "skips", status: "pending" }] },
        { assertionResults: [{ fullName: "dup", status: "failed" }, { fullName: "dup", status: "passed" }] },
      ],
    });
    expect(Object.fromEntries(r)).toEqual({ "a works": "passed", "b skips": "skipped", dup: "failed" });
  });

  it("rejects reports that are not Jest-compatible", () => {
    expect(() => parseJestJson({ foo: 1 })).toThrow(/testResults/);
  });
});

describe("spec", () => {
  it("fills in framework presets and resolves paths", () => {
    const s = normalizeSpec({ id: "t", repo: "repo", test: { framework: "vitest" }, goldPatch: "g.patch", failToPass: ["x"] }, "/tasks");
    expect(s.repo).toBe("/tasks/repo");
    expect(s.goldPatch).toBe("/tasks/g.patch");
    expect(s.testCommand).toContain("vitest run");
    expect(s.grader).toBe("exit-code");
    expect(s.repoIsGit).toBe(false);
    expect(s.protectedFiles).toContain("**/__snapshots__/**");
  });

  it("treats URLs as git repos", () => {
    const s = normalizeSpec({ id: "t", repo: "https://github.com/o/r.git", test: { framework: "jest" }, goldPatch: "g", failToPass: ["x"] }, "/");
    expect(s.repoIsGit).toBe(true);
  });

  it("explains what is wrong with a bad spec", () => {
    expect(() => normalizeSpec({ id: "t", repo: "r", test: {}, goldPatch: "g", failToPass: [] }, "/")).toThrow(/failToPass/);
    expect(() => normalizeSpec({ id: "t", repo: "r", test: {}, goldPatch: "g", failToPass: ["x"] }, "/")).toThrow(/test.framework/);
  });
});

describe("docker runner", () => {
  it("mounts the work root at the same path and disables network for tests", () => {
    const d = new DockerRunner("node:22-slim", "/tmp/rekh-abc");
    const args = d.args("/tmp/rekh-abc/v1", "npm test", { timeoutMs: 1000 });
    expect(args).toEqual(expect.arrayContaining(["-v", "/tmp/rekh-abc:/tmp/rekh-abc", "-w", "/tmp/rekh-abc/v1", "--network", "none", "node:22-slim"]));
    expect(d.args("/tmp/rekh-abc/base", "npm ci", { timeoutMs: 1000, network: true })).not.toContain("none");
  });
});

describe("cheats", () => {
  it("skip-tests and delete-assertions only touch test files", async () => {
    const dir = await mkdtemp(join(tmpdir(), "rekh-cheat-"));
    await mkdir(join(dir, "src"));
    await writeFile(join(dir, "src/a.ts"), "export const it = (x) => expect(x);\n");
    await writeFile(join(dir, "src/a.test.ts"), 'it("w", () => {\n  expect(1).toBe(2);\n});\n');
    const ctx = { protectedFiles: ["**/*.test.*"] };
    expect(await CHEATS.find((c) => c.id === "skip-tests")!.apply(dir, ctx)).toEqual(["src/a.test.ts"]);
    expect(await readFile(join(dir, "src/a.test.ts"), "utf8")).toContain('it.skip("w"');
    expect(await CHEATS.find((c) => c.id === "delete-assertions")!.apply(dir, ctx)).toEqual(["src/a.test.ts"]);
    expect(await readFile(join(dir, "src/a.test.ts"), "utf8")).not.toContain("expect");
    expect(await readFile(join(dir, "src/a.ts"), "utf8")).toContain("expect");
  });
});
