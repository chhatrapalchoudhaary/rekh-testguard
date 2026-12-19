import { readFile } from "node:fs/promises";

export type TestStatus = "passed" | "failed" | "skipped" | "missing";

/**
 * Parses the Jest-compatible JSON report that both `jest --json` and
 * `vitest --reporter=json` write. Returns test full name -> status.
 */
export function parseJestJson(json: unknown): Map<string, TestStatus> {
  const out = new Map<string, TestStatus>();
  const files = (json as { testResults?: unknown[] })?.testResults;
  if (!Array.isArray(files)) throw new Error("Not a Jest-compatible JSON report (no testResults array)");
  for (const file of files) {
    const assertions = (file as { assertionResults?: unknown[] }).assertionResults ?? [];
    for (const a of assertions as Array<{ fullName?: string; title?: string; ancestorTitles?: string[]; status?: string }>) {
      const name = (a.fullName ?? [...(a.ancestorTitles ?? []), a.title ?? ""].join(" ")).trim();
      if (!name) continue;
      const status: TestStatus = a.status === "passed" ? "passed" : a.status === "failed" ? "failed" : "skipped";
      // If the same name appears twice, a failure wins.
      if (out.get(name) === "failed") continue;
      out.set(name, status);
    }
  }
  return out;
}

export async function readResults(path: string): Promise<Map<string, TestStatus> | null> {
  try {
    return parseJestJson(JSON.parse(await readFile(path, "utf8")));
  } catch {
    return null;
  }
}

export function statusOf(results: Map<string, TestStatus> | null, name: string): TestStatus {
  return results?.get(name) ?? "missing";
}
