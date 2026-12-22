/**
 * Minimal unified-diff parser. Enough to split a patch into hunks, rebuild a
 * single-hunk patch, and find the lines a patch adds.
 */

export interface Hunk {
  header: string; // "@@ -a,b +c,d @@ ..."
  oldStart: number;
  oldLines: number;
  newStart: number;
  newLines: number;
  lines: string[]; // body lines, each starting with " ", "+", "-" or "\"
}

export interface FilePatch {
  /** Header lines before the first hunk (diff --git, ---, +++, mode lines...). */
  headerLines: string[];
  oldPath: string | null; // null for new files
  newPath: string | null; // null for deleted files
  hunks: Hunk[];
}

export interface AddedLine {
  file: string;
  /** 1-based line number in the patched file. */
  line: number;
  text: string;
}

const HUNK_RE = /^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@/;

function stripPrefix(p: string): string | null {
  const path = p.split("\t")[0]!.trim();
  if (path === "/dev/null") return null;
  return path.replace(/^[ab]\//, "");
}

export function parsePatch(text: string): FilePatch[] {
  // Split on "\n" only. Hunk body lines keep a trailing "\r" when the patched file
  // uses CRLF endings, so single-hunk patches rebuilt from them still apply.
  const rawLines = text.split("\n");
  const files: FilePatch[] = [];
  let current = null as FilePatch | null;
  let hunk = null as Hunk | null;

  const startFile = () => {
    current = { headerLines: [], oldPath: null, newPath: null, hunks: [] };
    files.push(current);
    hunk = null;
  };

  for (const raw of rawLines) {
    const line = hunk && !hunkComplete(hunk) ? raw : raw.replace(/\r$/, "");
    if (line.startsWith("diff --git ")) {
      startFile();
      current!.headerLines.push(line);
      continue;
    }
    if (line.startsWith("--- ") && (!hunk || hunkComplete(hunk))) {
      if (!current || current.hunks.length > 0) startFile();
      current!.headerLines.push(line);
      current!.oldPath = stripPrefix(line.slice(4));
      continue;
    }
    if (line.startsWith("+++ ") && current && current.hunks.length === 0) {
      current.headerLines.push(line);
      current.newPath = stripPrefix(line.slice(4));
      continue;
    }
    const m = HUNK_RE.exec(line);
    if (m && current) {
      hunk = {
        header: line,
        oldStart: Number(m[1]),
        oldLines: m[2] === undefined ? 1 : Number(m[2]),
        newStart: Number(m[3]),
        newLines: m[4] === undefined ? 1 : Number(m[4]),
        lines: [],
      };
      current.hunks.push(hunk);
      continue;
    }
    if (hunk && (line.startsWith(" ") || line.startsWith("+") || line.startsWith("-") || line.startsWith("\\"))) {
      hunk.lines.push(line);
      continue;
    }
    if (current && current.hunks.length === 0 && line !== "") {
      current.headerLines.push(line);
    }
  }
  return files.filter((f) => f.hunks.length > 0);
}

function hunkComplete(h: Hunk): boolean {
  let oldSeen = 0;
  let newSeen = 0;
  for (const l of h.lines) {
    if (l.startsWith(" ")) {
      oldSeen++;
      newSeen++;
    } else if (l.startsWith("-")) oldSeen++;
    else if (l.startsWith("+")) newSeen++;
  }
  return oldSeen >= h.oldLines && newSeen >= h.newLines;
}

export function filePath(f: FilePatch): string {
  return (f.newPath ?? f.oldPath)!;
}

/** A patch containing only one hunk of one file. */
export function singleHunkPatch(file: FilePatch, hunk: Hunk): string {
  const header = file.headerLines.filter((l) => l.startsWith("--- ") || l.startsWith("+++ "));
  const fallback = [`--- ${file.oldPath ? "a/" + file.oldPath : "/dev/null"}`, `+++ ${file.newPath ? "b/" + file.newPath : "/dev/null"}`];
  return [...(header.length === 2 ? header : fallback), hunk.header, ...hunk.lines, ""].join("\n");
}

/** Line text without a trailing carriage return (CRLF files). */
export const stripCR = (s: string): string => (s.endsWith("\r") ? s.slice(0, -1) : s);

export function addedLines(file: FilePatch): AddedLine[] {
  if (!file.newPath) return [];
  const out: AddedLine[] = [];
  for (const h of file.hunks) {
    let n = h.newStart;
    for (const l of h.lines) {
      if (l.startsWith("+")) {
        out.push({ file: file.newPath, line: n, text: stripCR(l.slice(1)) });
        n++;
      } else if (l.startsWith(" ")) {
        n++;
      }
    }
  }
  return out;
}

export function hunkLabel(file: FilePatch, hunk: Hunk): string {
  const end = hunk.newStart + Math.max(hunk.newLines - 1, 0);
  return `${filePath(file)}:${hunk.newStart}-${end}`;
}
