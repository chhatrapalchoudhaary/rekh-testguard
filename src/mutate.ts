import type { AddedLine } from "./diff.js";

/**
 * Diff-scoped mutation testing: small, plausible "almost right" edits to the
 * lines the gold patch added. If the tests still pass with a mutant, an agent
 * could ship that wrong code and get full marks.
 */
export interface Mutant {
  id: number;
  file: string;
  line: number;
  operator: string;
  original: string;
  mutated: string;
}

interface Operator {
  name: string;
  re: RegExp;
  replace: (match: string, ...groups: string[]) => string;
}

const OPERATORS: Operator[] = [
  { name: "flip-strict-equality", re: /===/, replace: () => "!==" },
  { name: "flip-strict-inequality", re: /!==/, replace: () => "===" },
  { name: "boundary >= to >", re: / >= /, replace: () => " > " },
  { name: "boundary <= to <", re: / <= /, replace: () => " < " },
  { name: "boundary > to >=", re: / > /, replace: () => " >= " },
  { name: "boundary < to <=", re: / < /, replace: () => " <= " },
  { name: "and to or", re: /&&/, replace: () => "||" },
  { name: "or to and", re: /\|\|/, replace: () => "&&" },
  { name: "true to false", re: /\btrue\b/, replace: () => "false" },
  { name: "false to true", re: /\bfalse\b/, replace: () => "true" },
  { name: "plus to minus", re: / \+ /, replace: () => " - " },
  { name: "minus to plus", re: / - /, replace: () => " + " },
  { name: "increment number", re: /(?<![\w.$])(\d+)(?![\w.])/, replace: (_m, n) => String(Number(n) + 1) },
  { name: "negate condition", re: /\bif \((.+)\)(\s*\{?\s*)$/, replace: (_m, cond, tail) => `if (!(${cond}))${tail}` },
  { name: "return undefined", re: /\breturn (?!undefined\b)[^;]+;/, replace: () => "return undefined;" },
];

function isMutable(text: string): boolean {
  const t = text.trim();
  if (!t) return false;
  if (t.startsWith("//") || t.startsWith("*") || t.startsWith("/*")) return false;
  if (/^(import|export \{|export \*|export type|type |interface )/.test(t)) return false;
  return true;
}

/** Blank out string literal contents so operators don't fire inside them. */
function maskStrings(text: string): string {
  return text.replace(/(["'`])(?:\\.|(?!\1).)*\1/g, (m) => m[0] + " ".repeat(Math.max(m.length - 2, 0)) + m[m.length - 1]);
}

export function generateMutants(lines: AddedLine[], max: number): Mutant[] {
  const all: Omit<Mutant, "id">[] = [];
  for (const l of lines) {
    if (!isMutable(l.text)) continue;
    const masked = maskStrings(l.text);
    for (const op of OPERATORS) {
      const m = op.re.exec(masked);
      if (!m) continue;
      const replacement = op.replace(...(m as unknown as [string, ...string[]]));
      // Use the original text for the parts outside the match.
      const groupsSource = op.re.exec(l.text.slice(m.index, m.index + m[0].length));
      const realReplacement = groupsSource ? op.replace(...(groupsSource as unknown as [string, ...string[]])) : replacement;
      const mutated = l.text.slice(0, m.index) + realReplacement + l.text.slice(m.index + m[0].length);
      if (mutated !== l.text) all.push({ file: l.file, line: l.line, operator: op.name, original: l.text, mutated });
    }
  }
  // Spread the budget evenly across the patch instead of taking the first N.
  const picked = all.length <= max ? all : Array.from({ length: max }, (_, i) => all[Math.floor((i * all.length) / max)]!);
  return picked.map((m, i) => ({ ...m, id: i + 1 }));
}
