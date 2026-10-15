import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";

import { afterEach, describe, expect, it, vi } from "vitest";

import {
  EvidenceCollector,
  parseLcov,
  parseTap,
  parseTests,
  parseVitestJson,
  type EvidenceCheckConfig,
} from "../../src/evidence/index.js";
import {
  CORRECT_SOURCE,
  createSampleProject,
  DEFECTIVE_SOURCE,
  NODE_TEST_CHECK,
  type SampleProject,
} from "../helpers/sample-project.js";

// Each test starts real programs.
vi.setConfig({ testTimeout: 60_000 });

const projects: SampleProject[] = [];
const project = (source = CORRECT_SOURCE): SampleProject => {
  const created = createSampleProject(source);
  projects.push(created);
  return created;
};
const script = (
  code: string,
  overrides: Partial<EvidenceCheckConfig> = {},
): EvidenceCheckConfig => ({
  name: "script",
  kind: "check",
  command: "node",
  args: ["-e", code],
  parser: "exit-code",
  required: true,
  ...overrides,
});
const collector = (
  target: SampleProject,
  checks: readonly EvidenceCheckConfig[] = [NODE_TEST_CHECK],
  timeoutMs = 20_000,
): EvidenceCollector =>
  new EvidenceCollector({
    root: target.root,
    checks,
    timeoutMs,
    coverageFile: "coverage/lcov.info",
  });
const request = { changedFiles: ["max.js"], requireRepeat: true };

afterEach(() => {
  for (const entry of projects.splice(0)) {
    entry.remove();
  }
});

describe("EvidenceCollector", () => {
  it("measures full values for a passing suite", async () => {
    const run = await collector(project()).collect(request);

    expect(run.tests).toEqual({ total: 2, passed: 2, failed: 0, skipped: 0 });
    expect(run.trustInput).toEqual({
      testPassRate: 1,
      completeness: 1,
      evidenceQuality: 1,
      coverage: 1,
      reproducibility: 1,
    });
    expect(run.reasonCodes).toEqual([]);
  });

  it("measures the pass rate of a failing suite", async () => {
    const run = await collector(project(DEFECTIVE_SOURCE)).collect(request);

    expect(run.trustInput.testPassRate).toBe(0);
    expect(run.trustInput.completeness).toBe(1);
    expect(run.reasonCodes).toContain("required_check_failed");
  });

  it("gives 0 and no_tests when no test ran", async () => {
    const target = project();
    target.write("max.test.js", "console.log('no test here');\n");
    const run = await collector(target).collect(request);

    expect(run.tests.total).toBe(0);
    expect(run.trustInput.testPassRate).toBe(0);
    expect(run.reasonCodes).toContain("no_tests");
  });

  it("counts skipped tests as not passed", async () => {
    const target = project();
    target.write(
      "max.test.js",
      'const { test } = require("node:test");\ntest("a", () => {});\ntest.skip("b", () => {});\n',
    );
    const run = await collector(target).collect(request);

    expect(run.trustInput.testPassRate).toBe(0.5);
  });

  it("records a command that is missing", async () => {
    const run = await collector(project(), [
      { ...NODE_TEST_CHECK, command: "no-such-program-9c1f" },
    ]).collect(request);

    expect(run.checks[0]?.exitCode).toBe(null);
    expect(run.trustInput.completeness).toBe(0);
    expect(run.trustInput.evidenceQuality).toBe(0);
    expect(run.reasonCodes).toContain("evidence_command_unavailable");
  });

  it("stops a command at the time limit, with the programs it started", async () => {
    const target = project();
    const late = join(target.root, "coverage", "late.txt");
    const child = `setTimeout(() => require("fs").writeFileSync(${JSON.stringify(late)}, "x"), 1500)`;
    const startedAt = Date.now();
    const run = await collector(
      target,
      [
        script(
          `require("child_process").spawn(process.execPath, ["-e", ${JSON.stringify(child)}], { stdio: "inherit" }); setInterval(() => {}, 1000)`,
        ),
      ],
      400,
    ).collect({ changedFiles: [] });

    expect(run.checks[0]?.timedOut).toBe(true);
    expect(run.checks[0]?.exitCode).toBe(null);
    expect(run.reasonCodes).toContain("evidence_timeout");
    expect(Date.now() - startedAt).toBeLessThan(5_000);
    await new Promise((resolve) => setTimeout(resolve, 1_600));
    expect(existsSync(late)).toBe(false);
  });

  it("finds a test that does not give the same result twice", async () => {
    const target = project();
    target.write("coverage/count", "0");
    target.write(
      "max.test.js",
      `const fs = require("node:fs");
const { test } = require("node:test");
test("every second time", () => {
  const count = Number(fs.readFileSync("coverage/count", "utf8"));
  fs.writeFileSync("coverage/count", String(count + 1));
  if (count % 2 === 1) throw new Error("flaky");
});
`,
    );
    const run = await collector(target).collect(request);

    expect(run.trustInput.testPassRate).toBe(1);
    expect(run.trustInput.reproducibility).toBe(0);
    expect(run.reasonCodes).toContain("evidence_not_reproducible");
  });

  it("does not run twice when an earlier run fits, and does when files changed", async () => {
    const target = project();
    const counting = script(
      'require("fs").appendFileSync("coverage/runs", "x")',
      { kind: "test" },
    );
    const provider = collector(target, [counting]);
    const runs = (): number =>
      readFileSync(join(target.root, "coverage/runs"), "utf8").length;
    const first = await provider.collect({ changedFiles: [] });
    expect(first.trustInput.reproducibility).toBe(0);

    const second = await provider.collect({ ...request, previous: first });
    expect(second.trustInput.reproducibility).toBe(1);
    expect(runs()).toBe(2);

    target.write("max.js", `${CORRECT_SOURCE}// changed\n`);
    await provider.collect({ ...request, previous: first });
    expect(runs()).toBe(4);
  });

  it("marks evidence as stale when a check changes the project", async () => {
    const run = await collector(project(), [
      script('require("fs").appendFileSync("max.js", "// changed\\n")', {
        kind: "test",
      }),
    ]).collect(request);

    expect(run.reasonCodes).toContain("evidence_stale");
  });

  it("blocks on a failed required check that is not a test", async () => {
    const run = await collector(project(), [
      NODE_TEST_CHECK,
      script("process.exit(3)", { name: "lint" }),
    ]).collect(request);

    expect(run.trustInput.testPassRate).toBe(1);
    expect(run.trustInput.completeness).toBe(1);
    expect(run.reasonCodes).toEqual(["required_check_failed"]);
  });

  it("does not use a coverage report from an earlier run", async () => {
    const target = project();
    target.write("coverage/lcov.info", "SF:max.js\nDA:1,1\nend_of_record\n");
    const run = await collector(target, [
      script("process.exit(0)", { kind: "test" }),
    ]).collect(request);

    expect(run.coverageKnown).toBe(false);
    expect(run.trustInput.coverage).toBe(0);
  });

  it("measures coverage on the changed files only", async () => {
    const target = project();
    target.write(
      "max.test.js",
      'const assert = require("node:assert");\nconst { test } = require("node:test");\nconst { max } = require("./max.js");\ntest("one branch", () => assert.equal(max(2, 1), 2));\n',
    );
    const run = await collector(target).collect(request);

    expect(run.trustInput.coverage).toBe(5 / 6);
  });

  it("never starts a shell", async () => {
    const target = project();
    await collector(target, [
      {
        ...script(""),
        args: ["-e", "0", "; touch injected", "&& touch injected"],
      },
    ]).collect(request);

    expect(existsSync(join(target.root, "injected"))).toBe(false);
  });
});

describe("evidence parsers", () => {
  it("counts members of a TAP group once and keeps a group's own failure", () => {
    const tests = parseTap(
      [
        "TAP version 13",
        "# ok 9 - printed by the program",
        "    ok 1 - inner",
        "    ok 2 - later # SKIP",
        "not ok 1 - group",
        "  ---",
        "  error: |-",
        "    ok 7 - text inside a diagnostic",
        "  ...",
        "ok 2 - outer",
        "1..2",
      ].join("\n"),
    );

    expect(tests).toEqual([
      { name: "group > inner", status: "passed" },
      { name: "group > later", status: "skipped" },
      { name: "group > (group)", status: "failed" },
      { name: "outer", status: "passed" },
    ]);
  });

  it("reads the Vitest report, also for a file that does not load", () => {
    const report = JSON.stringify({
      testResults: [
        {
          name: "a.test.ts",
          status: "passed",
          assertionResults: [
            { fullName: "one", status: "passed" },
            { fullName: "two", status: "pending" },
          ],
        },
        { name: "b.test.ts", status: "failed", assertionResults: [] },
      ],
    });

    expect(
      parseVitestJson(`some text\n${report}\n`).map((test) => test.status),
    ).toEqual(["passed", "skipped", "failed"]);
  });

  it("does not believe a clean report with a failing exit code", () => {
    expect(
      parseTests("tap", "ok 1 - a", 1, "unit").map((test) => test.status),
    ).toEqual(["passed", "failed"]);
  });

  it("joins repeated lcov records of one file", () => {
    expect(
      parseLcov(
        "SF:a.js\nDA:1,0\nDA:2,1\nend_of_record\nSF:a.js\nDA:1,3\nend_of_record\n",
      ).get("a.js"),
    ).toEqual({ covered: 2, total: 2 });
  });
});
