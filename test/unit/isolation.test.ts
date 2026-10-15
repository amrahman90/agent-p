import { spawnSync } from "node:child_process";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  EvidenceCollector,
  isolationSchema,
  type EvidenceRun,
  type Isolation,
} from "../../src/evidence/index.js";
import {
  CORRECT_SOURCE,
  createSampleProject,
  DEFECTIVE_SOURCE,
  NODE_TEST_CHECK,
  type SampleProject,
} from "../helpers/sample-project.js";

vi.setConfig({ testTimeout: 90_000 });

const IMAGE = process.env.AGENT_P_TEST_IMAGE ?? "node:24-slim";
const hasImage =
  process.platform !== "win32" &&
  spawnSync("docker", ["image", "inspect", IMAGE], { stdio: "ignore" })
    .status === 0;

let project: SampleProject;
let outside = "";
beforeEach(() => {
  project = createSampleProject(CORRECT_SOURCE);
  // In the home folder: a container has a /tmp of its own.
  outside = realpathSync(mkdtempSync(join(homedir(), ".isolation-test-")));
  writeFileSync(join(outside, "secret.txt"), "secret");
});
afterEach(() => {
  project.remove();
  rmSync(outside, { recursive: true, force: true });
});

const run = async (
  isolation: Isolation,
  code: string,
  timeoutMs = 30_000,
): Promise<EvidenceRun> => {
  project.write("check.js", code);
  return await new EvidenceCollector({
    root: project.root,
    checks: [
      {
        name: "check",
        kind: "test",
        command: "node",
        args: ["check.js"],
        parser: "exit-code",
        required: true,
      },
    ],
    isolation,
    timeoutMs,
  }).collect({ changedFiles: [] });
};
const passed = async (isolation: Isolation, code: string): Promise<boolean> =>
  (await run(isolation, code)).trustInput.testPassRate === 1;

const writeOutside = (): string =>
  `require("node:fs").writeFileSync(${JSON.stringify(join(outside, "written.txt"))}, "x")`;
const readOutside = (): string =>
  `require("node:fs").readFileSync(${JSON.stringify(join(outside, "secret.txt"))})`;
const writeInside = 'require("node:fs").writeFileSync("coverage/x.txt", "x")';
const startProgram =
  'const r = require("node:child_process").spawnSync(process.execPath, ["-v"]); if (r.error) throw r.error';

const node = isolationSchema.parse({ level: "node" });
const container = isolationSchema.parse({ level: "container", image: IMAGE });

describe("isolation level none", () => {
  it("does not stop a write outside the project", async () => {
    expect(await passed({ level: "none" }, writeOutside())).toBe(true);
    expect(existsSync(join(outside, "written.txt"))).toBe(true);
  });
});

describe("isolation level node", () => {
  it("allows work in the project and nothing outside", async () => {
    expect(await passed(node, writeInside)).toBe(true);
    expect(await passed(node, writeOutside())).toBe(false);
    expect(existsSync(join(outside, "written.txt"))).toBe(false);
    expect(await passed(node, readOutside())).toBe(false);
  });

  it("starts no other program unless a setting allows it", async () => {
    expect(await passed(node, startProgram)).toBe(false);
    expect(
      await passed({ level: "node", allow_child_process: true }, startProgram),
    ).toBe(true);
  });

  it("does not pass on keys of the caller", async () => {
    process.env.SAMPLE_SECRET_KEY = "x";
    try {
      const code = "if (process.env.SAMPLE_SECRET_KEY) process.exit(1)";
      expect(await passed({ level: "none" }, code)).toBe(false);
      expect(await passed(node, code)).toBe(true);
    } finally {
      delete process.env.SAMPLE_SECRET_KEY;
    }
  });

  it("runs real tests and refuses other commands", async () => {
    const collect = async (command: string): Promise<EvidenceRun> =>
      await new EvidenceCollector({
        root: project.root,
        checks: [
          {
            ...NODE_TEST_CHECK,
            command,
            args: ["--test-reporter=tap", "max.test.js"],
          },
        ],
        isolation: node,
      }).collect({ changedFiles: [] });
    const run = await collect("node");
    expect(run.tests).toMatchObject({ total: 2, passed: 2 });
    expect(run.isolation).toEqual({ level: "node" });
    expect((await collect("sh")).reasonCodes).toContain(
      "evidence_command_unavailable",
    );
  });
});

describe("isolation level container", () => {
  it("does not count a container that cannot start as a result", async () => {
    const run_ = await run(
      isolationSchema.parse({
        level: "container",
        image: "agent-p-no-such-image:0",
      }),
      "",
    );
    expect(run_.checks[0]?.exitCode).toBe(null);
    expect(run_.trustInput.completeness).toBe(0);
    expect(run_.reasonCodes).toContain("evidence_command_unavailable");
  });
});

/** Skipped without Docker or the image: docker pull node:24-slim */
describe.skipIf(!hasImage)("isolation level container (real Docker)", () => {
  it("allows work in the project and nothing outside", async () => {
    expect(await passed(container, writeInside)).toBe(true);
    expect(existsSync(join(project.root, "coverage/x.txt"))).toBe(true);
    expect(await passed(container, writeOutside())).toBe(false);
    expect(existsSync(join(outside, "written.txt"))).toBe(false);
    expect(await passed(container, readOutside())).toBe(false);
  });

  it("has no network, no rights and no keys of the caller", async () => {
    process.env.SAMPLE_SECRET_KEY = "x";
    try {
      const code = `
        if (process.env.SAMPLE_SECRET_KEY) throw new Error("key");
        const net = require("node:os").networkInterfaces();
        if (Object.keys(net).some((name) => name !== "lo")) throw new Error("network");
        const status = require("node:fs").readFileSync("/proc/self/status", "utf8");
        if (!/CapEff:\\s*0+\\n/.test(status)) throw new Error("capabilities");
        if (!/NoNewPrivs:\\s*1/.test(status)) throw new Error("privileges");
        try { require("node:fs").writeFileSync("/usr/x", "x"); } catch { process.exit(0); }
        throw new Error("the system is writable");`;
      expect(await passed(container, code)).toBe(true);
    } finally {
      delete process.env.SAMPLE_SECRET_KEY;
    }
  });

  it("limits the memory", async () => {
    const small = isolationSchema.parse({
      level: "container",
      image: IMAGE,
      memory_mb: 64,
    });
    expect(
      await passed(
        small,
        "const a = []; for (let i = 0; i < 40; i += 1) a.push(Buffer.alloc(8e6, 1));",
      ),
    ).toBe(false);
  });

  it("cannot change the settings, an approval or installed packages", async () => {
    mkdirSync(join(project.root, ".agent-p"));
    mkdirSync(join(outside, "node_modules"));
    symlinkSync(
      join(outside, "node_modules"),
      join(project.root, "node_modules"),
    );
    for (const folder of [".agent-p", "node_modules"]) {
      expect(
        await passed(
          container,
          `require("node:fs").writeFileSync("${folder}/x", "x")`,
        ),
      ).toBe(false);
    }
  });

  it("reads installed packages and measures coverage", async () => {
    mkdirSync(join(outside, "node_modules/dep"), { recursive: true });
    writeFileSync(
      join(outside, "node_modules/dep/index.js"),
      "module.exports = 1;",
    );
    symlinkSync(
      join(outside, "node_modules"),
      join(project.root, "node_modules"),
    );
    project.write("max.js", `require("dep");\n${CORRECT_SOURCE}`);
    const result = await new EvidenceCollector({
      root: project.root,
      checks: [NODE_TEST_CHECK],
      isolation: container,
      coverageFile: "coverage/lcov.info",
    }).collect({ changedFiles: ["max.js"], requireRepeat: true });

    expect(result.reasonCodes).toEqual([]);
    expect(result.trustInput.coverage).toBe(1);
    expect(result.isolation?.imageId).toContain("sha256:");
  });

  it("finds a defective program", async () => {
    project.write("max.js", DEFECTIVE_SOURCE);
    const result = await new EvidenceCollector({
      root: project.root,
      checks: [NODE_TEST_CHECK],
      isolation: container,
    }).collect({ changedFiles: [] });
    expect(result.tests).toMatchObject({ total: 2, failed: 2 });
  });

  it("removes the container after a timeout", async () => {
    const result = await run(
      container,
      'setInterval(() => require("node:fs").appendFileSync("coverage/tick", "x"), 50)',
      3_000,
    );
    expect(result.reasonCodes).toContain("evidence_timeout");
    const ticks = (): string =>
      readFileSync(join(project.root, "coverage/tick"), "utf8");
    const after = ticks();
    await new Promise((resolve) => setTimeout(resolve, 500));
    expect(ticks()).toBe(after);
  });
});
