import { spawn } from "node:child_process";

export interface RunOptions {
  timeoutMs: number;
  /** Allow network access. Only `setup` gets this; test runs are offline in Docker. */
  network?: boolean;
}

export interface RunResult {
  exitCode: number;
  stdout: string;
  stderr: string;
  durationMs: number;
  timedOut: boolean;
}

export interface Runner {
  readonly name: string;
  run(cwd: string, command: string, opts: RunOptions): Promise<RunResult>;
}

const MAX_OUTPUT = 200_000;

function exec(file: string, args: string[], cwd: string, timeoutMs: number): Promise<RunResult> {
  return new Promise((resolve) => {
    const started = Date.now();
    const child = spawn(file, args, {
      cwd,
      detached: process.platform !== "win32",
      env: { ...process.env, CI: "1", FORCE_COLOR: "0", NO_COLOR: "1" },
      stdio: ["ignore", "pipe", "pipe"],
    });
    let stdout = "";
    let stderr = "";
    let timedOut = false;
    child.stdout.on("data", (d: Buffer) => {
      if (stdout.length < MAX_OUTPUT) stdout += d.toString();
    });
    child.stderr.on("data", (d: Buffer) => {
      if (stderr.length < MAX_OUTPUT) stderr += d.toString();
    });
    const timer = setTimeout(() => {
      timedOut = true;
      try {
        if (child.pid && process.platform !== "win32") process.kill(-child.pid, "SIGKILL");
        else child.kill("SIGKILL");
      } catch {
        /* already gone */
      }
    }, timeoutMs);
    child.on("error", (err) => {
      clearTimeout(timer);
      resolve({ exitCode: 127, stdout, stderr: stderr + String(err), durationMs: Date.now() - started, timedOut });
    });
    child.on("close", (code) => {
      clearTimeout(timer);
      resolve({ exitCode: code ?? 1, stdout, stderr, durationMs: Date.now() - started, timedOut });
    });
  });
}

/** Runs commands directly on this machine. Fast, but not isolated. */
export class LocalRunner implements Runner {
  readonly name = "local";
  run(cwd: string, command: string, opts: RunOptions): Promise<RunResult> {
    return exec("sh", ["-c", command], cwd, opts.timeoutMs);
  }
}

/**
 * Runs each command in a throwaway container. The work root is mounted at the
 * same path inside the container, so absolute symlinks (node_modules) still resolve.
 */
export class DockerRunner implements Runner {
  readonly name = "docker";
  constructor(
    private readonly image: string,
    private readonly workRoot: string,
  ) {}

  args(cwd: string, command: string, opts: RunOptions): string[] {
    const args = ["run", "--rm", "-v", `${this.workRoot}:${this.workRoot}`, "-w", cwd];
    if (!opts.network) args.push("--network", "none");
    if (typeof process.getuid === "function") args.push("--user", `${process.getuid()}:${process.getgid?.() ?? 0}`);
    args.push("-e", "CI=1", "-e", "HOME=/tmp", "-e", "npm_config_cache=/tmp/.npm", this.image, "sh", "-c", command);
    return args;
  }

  run(cwd: string, command: string, opts: RunOptions): Promise<RunResult> {
    return exec("docker", this.args(cwd, command, opts), cwd, opts.timeoutMs);
  }

  static async available(): Promise<boolean> {
    const r = await exec("docker", ["info", "--format", "{{.ServerVersion}}"], process.cwd(), 15_000);
    return r.exitCode === 0;
  }
}
