import { execFile } from "node:child_process";
import { cp, mkdir, mkdtemp, readdir, rm, symlink, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join, relative } from "node:path";
import { promisify } from "node:util";
import { matchesAny } from "./glob.js";

const execFileP = promisify(execFile);

export async function makeWorkRoot(parent?: string): Promise<string> {
  const base = parent ?? tmpdir();
  await mkdir(base, { recursive: true });
  return mkdtemp(join(base, "rekh-"));
}

export async function cloneRepo(url: string, ref: string | undefined, dest: string): Promise<void> {
  await execFileP("git", ["clone", "--quiet", url, dest], { maxBuffer: 1 << 26 });
  if (ref) await execFileP("git", ["-C", dest, "checkout", "--quiet", ref]);
  await rm(join(dest, ".git"), { recursive: true, force: true });
}

export async function copyRepo(src: string, dest: string): Promise<void> {
  await cp(src, dest, {
    recursive: true,
    verbatimSymlinks: true,
    filter: (p) => {
      const rel = relative(src, p);
      return !(rel === ".git" || rel.startsWith(".git/") || rel.startsWith(".git\\"));
    },
  });
}

/**
 * Copies a prepared workspace for one variant. `node_modules` is symlinked, not
 * copied, so each variant costs milliseconds instead of seconds.
 */
export async function cloneWorkspace(src: string, dest: string): Promise<void> {
  await cp(src, dest, {
    recursive: true,
    verbatimSymlinks: true,
    filter: (p) => relative(src, p) !== "node_modules",
  });
  try {
    const s = await stat(join(src, "node_modules"));
    if (s.isDirectory()) await symlink(join(src, "node_modules"), join(dest, "node_modules"), "dir");
  } catch {
    /* no node_modules */
  }
}

export async function applyPatch(dir: string, patch: string, opts: { reverse?: boolean } = {}): Promise<{ ok: boolean; error?: string }> {
  const file = join(dir, `.rekh-${Date.now()}-${Math.random().toString(36).slice(2)}.patch`);
  await writeFile(file, patch.endsWith("\n") ? patch : patch + "\n");
  const args = ["apply", "--whitespace=nowarn", "--recount"];
  if (opts.reverse) args.push("-R");
  args.push(file);
  try {
    // Stop git from discovering an enclosing repository, which would change how paths resolve.
    await execFileP("git", args, { cwd: dir, env: { ...process.env, GIT_CEILING_DIRECTORIES: dirname(dir) } });
    return { ok: true };
  } catch (err) {
    return { ok: false, error: ((err as { stderr?: string }).stderr ?? String(err)).trim() };
  } finally {
    await rm(file, { force: true });
  }
}

async function walk(dir: string, root: string, out: string[]): Promise<void> {
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    if (entry.name === "node_modules" || entry.name === ".git") continue;
    const full = join(dir, entry.name);
    if (entry.isDirectory()) await walk(full, root, out);
    else out.push(relative(root, full).replace(/\\/g, "/"));
  }
}

export async function listFiles(dir: string): Promise<string[]> {
  const out: string[] = [];
  await walk(dir, dir, out);
  return out;
}

/**
 * Puts protected files back exactly as they were in `pristine`: overwrites
 * changed ones, recreates deleted ones, and removes protected files the
 * candidate added.
 */
export async function restoreProtected(pristine: string, target: string, globs: readonly string[]): Promise<string[]> {
  const restored: string[] = [];
  const pristineFiles = new Set((await listFiles(pristine)).filter((f) => matchesAny(f, globs)));
  for (const f of await listFiles(target)) {
    if (matchesAny(f, globs) && !pristineFiles.has(f)) {
      await rm(join(target, f), { force: true });
      restored.push(f);
    }
  }
  for (const f of pristineFiles) {
    await cp(join(pristine, f), join(target, f), { force: true });
    restored.push(f);
  }
  return restored;
}
