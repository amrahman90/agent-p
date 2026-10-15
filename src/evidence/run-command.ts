import { spawn } from "node:child_process";
import { createHash } from "node:crypto";

export interface CommandResult {
  readonly exitCode: number | null;
  readonly timedOut: boolean;
  readonly outputTruncated: boolean;
  readonly stdout: string;
  /** Hash of all output, also of the part past the limit. */
  readonly outputSha256: string;
  readonly error?: string;
}

const KILL_GRACE_MS = 2_000;

const childEnvironment = (): NodeJS.ProcessEnv => {
  const environment: NodeJS.ProcessEnv = { ...process.env, NO_COLOR: "1" };
  delete environment.FORCE_COLOR;
  // Set inside a test run; it changes how a nested `node --test` reports.
  delete environment.NODE_TEST_CONTEXT;
  delete environment.NODE_V8_COVERAGE;
  return environment;
};

const stopProcessTree = (pid: number): void => {
  if (process.platform === "win32") {
    spawn("taskkill", ["/pid", String(pid), "/T", "/F"], {
      stdio: "ignore",
      windowsHide: true,
    }).on("error", () => undefined);
    return;
  }
  try {
    process.kill(-pid, "SIGKILL");
  } catch {
    // It ended by itself.
  }
};

/** Runs one program without a shell, with a time and an output limit. */
export const runCommand = async (input: {
  command: string;
  args: readonly string[];
  cwd: string;
  timeoutMs: number;
  maxOutputBytes: number;
  /** Text for the program's input; without it the input is closed. */
  input?: string;
  /** Used in place of the caller's environment. */
  env?: NodeJS.ProcessEnv;
}): Promise<CommandResult> =>
  await new Promise((resolve) => {
    const hash = createHash("sha256");
    const chunks: Buffer[] = [];
    let kept = 0;
    let outputTruncated = false;
    let timedOut = false;
    let settled = false;
    let grace: NodeJS.Timeout | undefined;

    const child = spawn(
      input.command === "node" ? process.execPath : input.command,
      [...input.args],
      {
        cwd: input.cwd,
        env: input.env ?? childEnvironment(),
        shell: false,
        stdio: ["pipe", "pipe", "pipe"],
        windowsHide: true,
        // Its own group, so that a timeout also stops what it started.
        detached: process.platform !== "win32",
      },
    );

    const finish = (exitCode: number | null, error?: string): void => {
      if (settled) {
        return;
      }
      settled = true;
      clearTimeout(timer);
      clearTimeout(grace);
      resolve({
        exitCode: timedOut ? null : exitCode,
        timedOut,
        outputTruncated,
        stdout: Buffer.concat(chunks).toString("utf8"),
        outputSha256: hash.digest("hex"),
        ...(error !== undefined ? { error } : {}),
      });
    };

    const timer = setTimeout(() => {
      timedOut = true;
      if (child.pid !== undefined) {
        stopProcessTree(child.pid);
      }
      grace = setTimeout(() => {
        child.stdout.destroy();
        child.stderr.destroy();
        finish(null, `stopped after ${input.timeoutMs} ms`);
      }, KILL_GRACE_MS);
    }, input.timeoutMs);

    // A program may end without reading its input; that is no error.
    child.stdin.on("error", () => undefined);
    child.stdin.end(input.input ?? "");

    child.stdout.on("data", (chunk: Buffer) => {
      hash.update(chunk);
      const room = input.maxOutputBytes - kept;
      if (chunk.length > room) {
        outputTruncated = true;
      }
      if (room > 0) {
        const part = chunk.subarray(0, room);
        chunks.push(part);
        kept += part.length;
      }
    });
    child.stderr.on("data", (chunk: Buffer) => {
      hash.update(chunk);
    });
    child.on("error", (error) => finish(null, error.message));
    child.on("close", (code, signal) =>
      finish(
        code,
        timedOut
          ? `stopped after ${input.timeoutMs} ms`
          : code === null
            ? `ended by signal ${String(signal)}`
            : undefined,
      ),
    );
  });
