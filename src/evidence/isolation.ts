import { randomUUID } from "node:crypto";
import { existsSync, mkdirSync, realpathSync } from "node:fs";
import { join } from "node:path";

import { z } from "zod";

import { runCommand, type CommandResult } from "./run-command.js";

export const isolationSchema = z.discriminatedUnion("level", [
  /** Checks run with the rights of the person who started agent-p. */
  z.object({ level: z.literal("none") }).strict(),
  /**
   * Node.js permissions: files outside the project cannot be read or written.
   * Not a protection against malicious code. Coverage does not work with it.
   */
  z
    .object({
      level: z.literal("node"),
      /** true: a started program has all rights again. */
      allow_child_process: z.boolean().default(false),
    })
    .strict(),
  /** A Docker container without network. The image must be there already. */
  z
    .object({
      level: z.literal("container"),
      image: z
        .string()
        .regex(/^[a-z0-9][\w./:@-]*$/iu)
        .default("node:24-slim"),
      memory_mb: z.number().int().min(64).default(1024),
      cpus: z.number().positive().default(2),
      pids: z.number().int().min(16).default(256),
    })
    .strict(),
]);
export type Isolation = z.infer<typeof isolationSchema>;

export interface IsolationRecord {
  readonly level: Isolation["level"];
  readonly image?: string;
  readonly imageId?: string;
}

interface CheckCommand {
  readonly command: string;
  readonly args: readonly string[];
}
interface Limits {
  readonly timeoutMs: number;
  readonly maxOutputBytes: number;
}

const PASSED_ON = ["PATH", "Path", "SystemRoot", "windir", "LANG", "PATHEXT"];

/** Without the caller's keys and tokens. */
const smallEnvironment = (temporary: string): NodeJS.ProcessEnv => ({
  ...Object.fromEntries(
    PASSED_ON.flatMap((name) =>
      process.env[name] === undefined ? [] : [[name, process.env[name]]],
    ),
  ),
  NO_COLOR: "1",
  HOME: temporary,
  TMPDIR: temporary,
  TMP: temporary,
  TEMP: temporary,
});

const modulesOf = (root: string): string | undefined => {
  const path = join(root, "node_modules");
  return existsSync(path) ? realpathSync(path) : undefined;
};

const unavailable = (error: string): CommandResult => ({
  exitCode: null,
  timedOut: false,
  outputTruncated: false,
  stdout: "",
  outputSha256: "",
  error,
});

const runWithNodePermissions = async (
  check: CheckCommand,
  root: string,
  isolation: Extract<Isolation, { level: "node" }>,
  limits: Limits,
): Promise<CommandResult> => {
  if (check.command !== "node") {
    return unavailable("isolation level node can only run the command node");
  }
  const temporary = join(root, ".agent-p", "tmp");
  mkdirSync(temporary, { recursive: true });
  const modules = modulesOf(root);
  return await runCommand({
    ...limits,
    command: "node",
    cwd: root,
    env: smallEnvironment(temporary),
    args: [
      "--permission",
      `--allow-fs-read=${join(root, "*")}`,
      `--allow-fs-write=${join(root, "*")}`,
      ...(modules !== undefined
        ? [`--allow-fs-read=${join(modules, "*")}`]
        : []),
      ...(isolation.allow_child_process ? ["--allow-child-process"] : []),
      ...check.args,
    ],
  });
};

const imageIdOf = async (
  image: string,
  root: string,
): Promise<string | undefined> => {
  const result = await runCommand({
    command: "docker",
    args: ["image", "inspect", "--format={{.Id}}", image],
    cwd: root,
    timeoutMs: 20_000,
    maxOutputBytes: 10_000,
  });
  const id = result.stdout.trim();
  return result.exitCode === 0 && id.length > 0 ? id : undefined;
};

/** Exit codes of `docker run` itself, before the program has run. */
const DOCKER_FAILURES: ReadonlySet<number> = new Set([125, 126, 127]);

const runInContainer = async (
  check: CheckCommand,
  root: string,
  isolation: Extract<Isolation, { level: "container" }>,
  limits: Limits,
): Promise<CommandResult> => {
  if (process.platform === "win32") {
    return unavailable("isolation level container needs Linux or macOS");
  }
  // With its service stopped, docker returns 1, like a program that failed.
  if ((await imageIdOf(isolation.image, root)) === undefined) {
    return unavailable(
      `Docker does not answer, or has no image ${isolation.image}`,
    );
  }
  const name = `agent-p-check-${randomUUID()}`;
  const modules = modulesOf(root);
  // The program must not change the history, the settings or an approval.
  const readOnly = [".git", ".agent-p"]
    .map((entry) => join(root, entry))
    .filter((path) => existsSync(path));
  const mount = (path: string, mode: "rw" | "ro"): string[] => [
    "--mount",
    `type=bind,"source=${path}","target=${path}"${mode === "ro" ? ",readonly" : ""}`,
  ];

  const result = await runCommand({
    ...limits,
    command: "docker",
    cwd: root,
    args: [
      "run",
      "--rm",
      "--init",
      "--pull=never",
      `--name=${name}`,
      "--network=none",
      "--read-only",
      "--tmpfs=/tmp:rw,mode=1777,size=256m",
      `--memory=${isolation.memory_mb}m`,
      `--memory-swap=${isolation.memory_mb}m`,
      `--cpus=${isolation.cpus}`,
      `--pids-limit=${isolation.pids}`,
      "--cap-drop=ALL",
      "--security-opt=no-new-privileges",
      `--user=${process.getuid?.() ?? 1000}:${process.getgid?.() ?? 1000}`,
      // The same paths as outside, so that links and reports fit.
      ...mount(root, "rw"),
      ...readOnly.flatMap((path) => mount(path, "ro")),
      ...(modules !== undefined ? mount(modules, "ro") : []),
      `--workdir=${root}`,
      "--env=NO_COLOR=1",
      "--env=HOME=/tmp",
      isolation.image,
      check.command,
      ...check.args,
    ],
  });
  if (result.timedOut) {
    // Stopping the docker program does not stop the container.
    await runCommand({
      command: "docker",
      args: ["rm", "--force", name],
      cwd: root,
      timeoutMs: 20_000,
      maxOutputBytes: 10_000,
    });
  }
  return result.exitCode !== null && DOCKER_FAILURES.has(result.exitCode)
    ? {
        ...result,
        exitCode: null,
        error: `the container could not start (docker exit code ${result.exitCode}); is the image ${isolation.image} there?`,
      }
    : result;
};

export const runIsolated = async (
  check: CheckCommand,
  root: string,
  isolation: Isolation,
  limits: Limits,
): Promise<CommandResult> => {
  switch (isolation.level) {
    case "node":
      return await runWithNodePermissions(check, root, isolation, limits);
    case "container":
      return await runInContainer(check, root, isolation, limits);
    case "none":
      return await runCommand({ ...check, ...limits, cwd: root });
  }
};

/** What was used, with the exact image, for the evidence record. */
export const describeIsolation = async (
  isolation: Isolation,
  root: string,
): Promise<IsolationRecord> => {
  if (isolation.level !== "container") {
    return { level: isolation.level };
  }
  const imageId = await imageIdOf(isolation.image, root);
  return {
    level: "container",
    image: isolation.image,
    ...(imageId !== undefined ? { imageId } : {}),
  };
};
