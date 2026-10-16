import { spawn } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

import { afterEach, describe, expect, it, vi } from "vitest";

import {
  CORRECT_SOURCE,
  createSampleProject,
  DEFECTIVE_SOURCE,
  NODE_TEST_CHECK,
  type SampleProject,
} from "../helpers/sample-project.js";

vi.setConfig({ testTimeout: 120_000 });

const here = dirname(fileURLToPath(import.meta.url));
const cliUrl = pathToFileURL(resolve(here, "../../src/cli.ts")).href;
const tsxUrl = pathToFileURL(
  resolve(here, "../../node_modules/tsx/dist/loader.mjs"),
).href;

const projects: SampleProject[] = [];
afterEach(() => {
  for (const entry of projects.splice(0)) {
    entry.remove();
  }
});

interface Outcome {
  readonly exitCode: number | null;
  readonly stderr: string;
  readonly root: string;
  readonly execution?: {
    readonly status: string;
    readonly completedPhases: readonly string[];
    readonly evidence: { readonly source: string };
    readonly blockedBy?: { readonly reasonCode: string };
  };
}

/** Runs the real command in a project of its own. */
const runWorkflow = async (
  source: string,
  args: readonly string[] = [],
  files: Readonly<Record<string, string>> = {},
  extra: {
    readonly settings?: object;
    readonly env?: NodeJS.ProcessEnv;
  } = {},
): Promise<Outcome> => {
  const project = createSampleProject(source);
  projects.push(project);
  project.write(
    ".agent-p/config.yaml",
    // JSON is valid YAML.
    JSON.stringify({
      evidence: {
        checks: [NODE_TEST_CHECK],
        coverage_file: "coverage/lcov.info",
      },
      ...extra.settings,
    }),
  );

  for (const [file, text] of Object.entries(files)) {
    project.write(file, text);
  }

  return await start(
    project.root,
    [
      "agents:workflow",
      "fix max",
      "--files",
      "max.js",
      "--workflow",
      "static",
      "--execute",
      ...args,
    ],
    extra.env,
  );
};

const start = async (
  root: string,
  args: readonly string[],
  env: NodeJS.ProcessEnv = process.env,
): Promise<Outcome> =>
  await new Promise((resolveRun, reject) => {
    const child = spawn(
      process.execPath,
      [
        "--import",
        tsxUrl,
        "--eval",
        `import(${JSON.stringify(cliUrl)}).then((m) => m.runCli(process.argv)).catch((error) => { process.stderr.write(String(error) + "\\n"); process.exitCode = 1; });`,
        "agent-p",
        ...args,
      ],
      { cwd: root, env, stdio: ["ignore", "pipe", "pipe"] },
    );
    let stdout = "";
    let stderr = "";
    child.stdout.on("data", (chunk) => (stdout += String(chunk)));
    child.stderr.on("data", (chunk) => (stderr += String(chunk)));
    child.on("error", reject);
    child.on("close", (exitCode) => {
      const start = stdout.indexOf("{");
      resolveRun({
        exitCode,
        stderr,
        root,
        ...(start >= 0
          ? {
              execution: (
                JSON.parse(stdout.slice(start)) as Pick<Outcome, "execution">
              ).execution,
            }
          : {}),
      } as Outcome);
    });
  });

const GOOD_VALUES = [
  "--test-pass-rate",
  "1",
  "--completeness",
  "1",
  "--evidence-quality",
  "1",
];

describe("agents:workflow exit codes", () => {
  it("returns 0 for a correct program, with no supplied value", async () => {
    const result = await runWorkflow(CORRECT_SOURCE);
    expect(result.exitCode, result.stderr).toBe(0);
    expect(result.execution?.status).toBe("completed");
    expect(result.execution?.evidence.source).toBe("measured");
    expect(result.execution?.completedPhases).toContain("deliver");
  });

  it("returns 2 when a condition blocks a defective program", async () => {
    const result = await runWorkflow(DEFECTIVE_SOURCE);
    expect(result.exitCode, result.stderr).toBe(2);
    expect(result.execution?.status).toBe("blocked");
    expect(result.execution?.blockedBy?.reasonCode).toBe("tests_not_passing");
  });

  it("returns 1 when the verdict fails, also with continue-on-failure", async () => {
    const result = await runWorkflow(DEFECTIVE_SOURCE, [
      "--continue-on-failure",
    ]);
    expect(result.exitCode, result.stderr).toBe(1);
    expect(result.execution?.completedPhases).not.toContain("deliver");
  });

  it("refuses good values typed in beside measured evidence", async () => {
    const result = await runWorkflow(DEFECTIVE_SOURCE, GOOD_VALUES);
    expect(result.exitCode).toBe(1);
    expect(result.stderr).toContain("cannot be combined");
  });

  it("marks typed-in values as supplied", async () => {
    const result = await runWorkflow(DEFECTIVE_SOURCE, [
      "--no-evidence",
      ...GOOD_VALUES,
    ]);
    expect(result.exitCode, result.stderr).toBe(0);
    expect(result.execution?.evidence.source).toBe("supplied");
  });
});

describe("agents:workflow --change", () => {
  const change = (replace: string): Record<string, string> => ({
    ".agent-p/change.json": JSON.stringify({
      edits: [{ path: "max.js", find: "a < b", replace }],
    }),
  });
  const source = (outcome: Outcome): string =>
    readFileSync(resolve(outcome.root, "max.js"), "utf8");

  it("delivers a correct change with exit code 0", async () => {
    const result = await runWorkflow(
      DEFECTIVE_SOURCE,
      ["--change", ".agent-p/change.json"],
      change("a > b"),
    );
    expect(result.exitCode, result.stderr).toBe(0);
    expect(source(result)).toBe(CORRECT_SOURCE);
  });

  it("leaves the project as it was after a wrong change, exit code 2", async () => {
    const result = await runWorkflow(
      DEFECTIVE_SOURCE,
      ["--change", ".agent-p/change.json"],
      change("a <= b"),
    );
    expect(result.exitCode, result.stderr).toBe(2);
    expect(source(result)).toBe(DEFECTIVE_SOURCE);
  });

  it("refuses a change without measured evidence", async () => {
    const result = await runWorkflow(
      DEFECTIVE_SOURCE,
      ["--change", ".agent-p/change.json", "--no-evidence", ...GOOD_VALUES],
      change("a > b"),
    );
    expect(result.exitCode).toBe(1);
    expect(result.stderr).toContain("needs measured evidence");
    expect(source(result)).toBe(DEFECTIVE_SOURCE);
  });
});

describe("agents:workflow with approval", () => {
  it("waits with exit code 3, and nobody can approve without a terminal", async () => {
    const waiting = await runWorkflow(
      DEFECTIVE_SOURCE,
      ["--change", ".agent-p/change.json"],
      {
        ".agent-p/change.json": JSON.stringify({
          edits: [{ path: "max.js", find: "a < b", replace: "a > b" }],
        }),
      },
      { settings: { approval: { mode: "always" } } },
    );
    expect(waiting.exitCode, waiting.stderr).toBe(3);
    const file = (): string =>
      readFileSync(resolve(waiting.root, "max.js"), "utf8");
    expect(file()).toBe(DEFECTIVE_SOURCE);

    const refused = await start(waiting.root, [
      "agents:approve",
      "default-session",
    ]);
    expect(refused.exitCode).toBe(1);
    expect(refused.stderr).toContain("person at a terminal");

    // As a person would leave it behind.
    const path = resolve(
      waiting.root,
      ".agent-p/approvals/default-session.json",
    );
    writeFileSync(
      path,
      JSON.stringify({
        ...(JSON.parse(readFileSync(path, "utf8")) as object),
        decision: { outcome: "approved", decidedAt: 1 },
      }),
    );
    const resumed = await start(waiting.root, ["agents:workflow", "--resume"]);
    expect(resumed.exitCode, resumed.stderr).toBe(0);
    expect(file()).toBe(CORRECT_SOURCE);
  });
});

describe("agents:workflow without ripgrep", () => {
  it("still works", async () => {
    const result = await runWorkflow(
      CORRECT_SOURCE,
      [],
      {},
      {
        env: { ...process.env, PATH: "", Path: "" },
      },
    );
    expect(result.exitCode, result.stderr).toBe(0);
    expect(result.stderr).toContain("built-in search");
  });
});

describe("agents:workflow with a long task", () => {
  it("works with the real roles", async () => {
    const project = createSampleProject(CORRECT_SOURCE);
    projects.push(project);
    const result = await start(project.root, [
      "agents:workflow",
      `Return the larger number. ${"Explain nothing. ".repeat(100)}\n>>> max(1, 2)\n2`,
      "--files",
      "max.js",
      "--workflow",
      "static",
      "--execute",
      "--no-evidence",
      ...GOOD_VALUES,
    ]);
    expect(result.exitCode, result.stderr).toBe(0);
    expect(result.execution?.completedPhases).toHaveLength(9);
  });
});
