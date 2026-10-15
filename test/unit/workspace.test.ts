import {
  chmodSync,
  existsSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  BuilderSubagent,
  ExpertOrchestrator,
  reviewDiff,
  ReviewerSubagent,
  TesterSubagent,
  VerifierSubagent,
} from "../../src/agents/index.js";
import {
  ModelEditor,
  modelEditorConfigSchema,
  parseAnswer,
  type ModelEditorConfig,
  type ProposedChange,
} from "../../src/editor/index.js";
import {
  EvidenceCollector,
  hashProjectTree,
} from "../../src/evidence/index.js";
import {
  D3WorkflowEngine,
  D3WorkflowExecutor,
} from "../../src/workflow/index.js";
import {
  unifiedDiff,
  Workspace,
  type WorkspaceOptions,
} from "../../src/workspace/index.js";
import {
  CORRECT_SOURCE,
  createSampleProject,
  DEFECTIVE_SOURCE,
  NODE_TEST_CHECK,
  type SampleProject,
} from "../helpers/sample-project.js";

vi.setConfig({ testTimeout: 60_000 });

const FIX: ProposedChange = {
  tests: [],
  edits: [{ path: "max.js", find: "a < b", replace: "a > b" }],
};

let project: SampleProject;
let workspaces: Workspace[] = [];
beforeEach(() => {
  project = createSampleProject(DEFECTIVE_SOURCE);
});
afterEach(() => {
  for (const workspace of workspaces) {
    workspace.dispose();
  }
  workspaces = [];
  project.remove();
});

const open = (
  change: Partial<ProposedChange>,
  options: Partial<WorkspaceOptions> = {},
): Workspace => {
  const workspace = new Workspace({
    root: project.root,
    editor: {
      kind: "patch",
      propose: async () => ({ tests: [], edits: [], ...change }),
    },
    ...options,
  });
  workspaces.push(workspace);
  return workspace;
};
const read = (root: string, file = "max.js"): string =>
  readFileSync(join(root, file), "utf8");
const originalTree = (): string => hashProjectTree(project.root);

describe("Workspace", () => {
  it("changes the copy first, and the original only on delivery", async () => {
    const before = originalTree();
    const workspace = open(FIX);
    const record = await workspace.applyEdits("fix", ["max.js"]);

    expect(read(workspace.root)).toBe(CORRECT_SOURCE);
    expect(originalTree()).toBe(before);
    expect(record.files).toEqual(["max.js"]);
    expect(record.diff).toContain("-  if (a < b) {\n+  if (a > b) {\n");

    expect(workspace.deliver().delivered).toBe(true);
    expect(read(project.root)).toBe(CORRECT_SOURCE);
  });

  it("creates, changes and deletes only the files of the change", async () => {
    project.write("old.js", "x\n");
    project.write("same.js", "y\n");
    const workspace = open({
      edits: [
        ...FIX.edits,
        { path: "lib/new.js", create: "z\n" },
        { path: "old.js", delete: true },
      ],
    });
    await workspace.applyEdits("fix", []);
    workspace.deliver();

    expect(read(project.root, "lib/new.js")).toBe("z\n");
    expect(existsSync(join(project.root, "old.js"))).toBe(false);
    expect(read(project.root, "same.js")).toBe("y\n");
    expect(readdirSync(project.root).sort()).toEqual([
      "coverage",
      "lib",
      "max.js",
      "max.test.js",
      "same.js",
    ]);
  });

  const refused: [string, ProposedChange["edits"], string][] = [
    [
      "text that is not there",
      [{ path: "max.js", find: "absent", replace: "x" }],
      "occurs 0 times",
    ],
    [
      "text that is there twice",
      [{ path: "max.js", find: "return", replace: "x" }],
      "occurs 2 times",
    ],
    [
      "a missing file",
      [{ path: "no.js", find: "a", replace: "b" }],
      "does not exist",
    ],
    ["a file that exists", [{ path: "max.js", create: "" }], "exists already"],
    ["a path outside", [{ path: "../out.js", create: "x" }], "escapes"],
    ["an absolute path", [{ path: "/out.js", create: "x" }], "escapes"],
    ["the Git folder", [{ path: ".git/hooks/x", create: "x" }], "may not"],
    ["a secrets file", [{ path: ".env", create: "x" }], "may not"],
    [
      "installed packages",
      [{ path: "node_modules/a.js", create: "x" }],
      "may not",
    ],
  ];
  for (const [name, edits, message] of refused) {
    it(`refuses ${name} and changes nothing`, async () => {
      const workspace = open({ edits: [...FIX.edits, ...edits] });
      await expect(workspace.applyEdits("fix", [])).rejects.toThrow(message);
      expect(read(workspace.root)).toBe(DEFECTIVE_SOURCE);
      expect(read(project.root)).toBe(DEFECTIVE_SOURCE);
    });
  }

  it("does not write through a link that leads outside", async () => {
    const outside = mkdtempSync(join(tmpdir(), "outside-"));
    try {
      symlinkSync(outside, join(project.root, "link"), "junction");
      await expect(
        open({ edits: [{ path: "link/x.js", create: "x" }] }).applyEdits(
          "fix",
          [],
        ),
      ).rejects.toThrow("link");
      expect(readdirSync(outside)).toEqual([]);
    } finally {
      rmSync(outside, { recursive: true, force: true });
    }
  });

  it("limits the number of files and the size", async () => {
    const edits = ["a.js", "b.js"].map((path) => ({ path, create: "x\n" }));
    await expect(
      open({ edits }, { maxFiles: 1 }).applyEdits("fix", []),
    ).rejects.toThrow("too many files");
    await expect(
      open(
        { edits: [{ path: "a.js", create: "x".repeat(500) }] },
        { maxChangeBytes: 400 },
      ).applyEdits("fix", []),
    ).rejects.toThrow("too large");
  });

  it("does not deliver over somebody else's change", async () => {
    const workspace = open(FIX);
    await workspace.applyEdits("fix", []);
    project.write("other.js", "new\n");
    expect(() => workspace.deliver()).toThrow("changed during the workflow");
    expect(read(project.root)).toBe(DEFECTIVE_SOURCE);
  });

  it("does not deliver a file that differs from the tested one", async () => {
    const workspace = open(FIX);
    await workspace.applyEdits("fix", []);
    writeFileSync(join(workspace.root, "max.js"), "other\n");
    expect(() => workspace.deliver()).toThrow("not the proposed one");
    expect(read(project.root)).toBe(DEFECTIVE_SOURCE);
  });

  it("restores every file when one cannot be written", async () => {
    const before = originalTree();
    const workspace = open({
      edits: [...FIX.edits, { path: "made/x.js", create: "x\n" }],
    });
    await workspace.applyEdits("fix", []);
    const target = workspace as unknown as {
      write: (root: string, path: string, text: string | null) => void;
    };
    const write = target.write.bind(workspace);
    target.write = (root, path, text) => {
      if (path === "made/x.js" && text !== null) {
        throw new Error("disk full");
      }
      write(root, path, text);
    };

    expect(() => workspace.deliver()).toThrow("disk full");
    expect(originalTree()).toBe(before);
    expect(workspace.record().delivered).toBe(false);
  });

  it("keeps Windows line ends", async () => {
    project.write("max.js", DEFECTIVE_SOURCE.replaceAll("\n", "\r\n"));
    const workspace = open({
      edits: [
        {
          path: "max.js",
          find: "  if (a < b) {\n    return a;\n",
          replace: "  if (a > b) {\n    return a;\n",
        },
      ],
    });
    await workspace.applyEdits("fix", []);
    expect(read(workspace.root)).toBe(CORRECT_SOURCE.replaceAll("\n", "\r\n"));
  });

  it("keeps the right to run a file", async () => {
    if (process.platform === "win32") {
      return;
    }
    chmodSync(join(project.root, "max.js"), 0o755);
    const workspace = open(FIX);
    await workspace.applyEdits("fix", []);
    workspace.deliver();
    expect(statSync(join(project.root, "max.js")).mode & 0o777).toBe(0o755);
  });
});

describe("unified diff", () => {
  it("marks new, deleted and unfinished files", () => {
    expect(unifiedDiff("a", null, "x\n")).toBe(
      "--- /dev/null\n+++ b/a\n@@ -0,0 +1,1 @@\n+x\n",
    );
    expect(unifiedDiff("a", "x\n", null)).toBe(
      "--- a/a\n+++ /dev/null\n@@ -1,1 +0,0 @@\n-x\n",
    );
    expect(unifiedDiff("a", "x", "y\n")).toBe(
      "--- a/a\n+++ b/a\n@@ -1,1 +1,1 @@\n-x\n\\ No newline at end of file\n+y\n",
    );
  });
});

describe("review of a diff by fixed rules", () => {
  const severities = (
    path: string,
    before: string | null,
    after: string | null,
  ): string[] =>
    reviewDiff(unifiedDiff(path, before, after)).map(
      (finding) => finding.severity,
    );

  it("finds secrets and weakened tests", () => {
    expect(severities("a.js", "", 'const password = "hunter22";\n')).toEqual([
      "critical",
      "low",
    ]);
    expect(severities("a.test.js", "test(1);\n", "")).toEqual(["high"]);
    expect(severities("a.test.js", "test(1);\n", null)).toEqual(["high"]);
    expect(severities("test/a.js", "", 'it.skip("x", f);\n')).toEqual(["high"]);
  });

  it("accepts new tests, and notes a change without one", () => {
    expect(
      severities("a.test.js", "test(1);\n", "test(1);\ntest(2);\n"),
    ).toEqual([]);
    expect(severities("a.js", "x\n", "y\n")).toEqual(["low"]);
  });

  it("is not misled by lines that look like a header", () => {
    expect(
      severities("a.test.js", "-- b/a.js\ntest(1);\n", "test(1);\n"),
    ).toEqual(["high"]);
  });
});

describe("workflow with a change", () => {
  const run = async (
    change: Partial<ProposedChange>,
    continueOnFailure = false,
  ) => {
    const workspace = open(change);
    const executor = new D3WorkflowExecutor(
      new ExpertOrchestrator(),
      {
        scout: {
          analyze: async () => ({
            summary: "scout",
            relevantFiles: ["max.js"],
            rankedFiles: [],
            domains: [],
            notes: [],
            risks: [],
          }),
        },
        builder: new BuilderSubagent(),
        tester: new TesterSubagent(),
        reviewer: new ReviewerSubagent(),
        verifier: new VerifierSubagent(),
      },
      Date.now,
      undefined,
      {
        change: workspace,
        evidence: new EvidenceCollector({
          root: workspace.root,
          checks: [NODE_TEST_CHECK],
          coverageFile: "coverage/lcov.info",
        }),
      },
    );
    return await executor.execute({
      plan: new D3WorkflowEngine().plan({
        sessionId: "s",
        query: "fix max",
        workflowMode: "static",
      }),
      continueOnFailure,
    });
  };

  it("delivers a correct change", async () => {
    const result = await run(FIX);
    expect(result.status).toBe("completed");
    expect(result.change?.delivered).toBe(true);
    expect(result.evidence.red?.tests.failed).toBe(2);
    expect(read(project.root)).toBe(CORRECT_SOURCE);
  });

  it("runs the tests of the change before the change itself", async () => {
    project.write("max.js", CORRECT_SOURCE);
    const result = await run({
      tests: [
        {
          path: "min.test.js",
          create:
            'const assert = require("node:assert");\nconst { test } = require("node:test");\nconst { min } = require("./max.js");\ntest("min", () => assert.equal(min(1, 2), 1));\n',
        },
        {
          path: "max.test.js",
          find: 'const { max } = require("./max.js");\n',
          replace:
            'const { max } = require("./max.js");\nrequire("./min.test.js");\n',
        },
      ],
      edits: [
        {
          path: "max.js",
          find: "exports.max",
          replace: "exports.min = (a, b) => (a < b ? a : b);\nexports.max",
        },
      ],
    });
    expect(result.status).toBe("completed");
    expect(result.evidence.red?.tests).toMatchObject({ passed: 2, failed: 1 });
    expect(result.evidence.green?.tests).toMatchObject({
      passed: 3,
      failed: 0,
    });
  });

  const rejected: [string, Partial<ProposedChange>][] = [
    [
      "a wrong change",
      { edits: [{ path: "max.js", find: "a < b", replace: "a <= b" }] },
    ],
    [
      "a change that weakens a test",
      {
        edits: [
          {
            path: "max.test.js",
            find: "max(2, 1), 2",
            replace: "max(2, 1), 1",
          },
          {
            path: "max.test.js",
            find: "max(1, 2), 2",
            replace: "max(1, 2), 1",
          },
        ],
      },
    ],
    [
      "a change that does not fit",
      { edits: [{ path: "max.js", find: "absent", replace: "" }] },
    ],
  ];
  for (const [name, change] of rejected) {
    for (const goOn of [false, true]) {
      it(`leaves the project as it was after ${name}${goOn ? ", also when it goes on" : ""}`, async () => {
        const before = originalTree();
        const result = await run(change, goOn);
        expect(["blocked", "failed"]).toContain(result.status);
        expect(result.change?.delivered).toBe(false);
        expect(originalTree()).toBe(before);
      });
    }
  }

  it("needs measured evidence", () => {
    expect(
      () =>
        new D3WorkflowExecutor(
          new ExpertOrchestrator(),
          {} as never,
          Date.now,
          undefined,
          { change: open(FIX) },
        ),
    ).toThrow("measured evidence");
  });
});

describe("ModelEditor", () => {
  const KEY = "test-key-value-123";
  let server: Server | undefined;
  let logs = "";
  beforeEach(() => {
    logs = mkdtempSync(join(tmpdir(), "model-logs-"));
    process.env.SAMPLE_MODEL_KEY = KEY;
  });
  afterEach(() => {
    server?.closeAllConnections();
    server?.close();
    server = undefined;
    delete process.env.SAMPLE_MODEL_KEY;
    rmSync(logs, { recursive: true, force: true });
  });

  /** A service on this computer that stands in for the model. */
  const service = async (
    status: number | "silent",
    text = JSON.stringify(FIX),
    stop = "end_turn",
  ): Promise<{ config: ModelEditorConfig; requests: string[] }> => {
    const requests: string[] = [];
    server = createServer((request, response) => {
      let body = "";
      request.on("data", (chunk) => (body += String(chunk)));
      request.on("end", () => {
        requests.push(`${String(request.headers["x-api-key"])} ${body}`);
        if (status === "silent") {
          return;
        }
        response.writeHead(status, { "content-type": "application/json" });
        response.end(
          JSON.stringify({
            model: "model-as-served",
            stop_reason: stop,
            content: [{ type: "text", text }],
          }),
        );
      });
    });
    await new Promise<void>((resolve) =>
      server?.listen(0, "127.0.0.1", resolve),
    );
    const { port } = server.address() as AddressInfo;
    return {
      requests,
      config: modelEditorConfigSchema.parse({
        via: "http",
        url: `http://127.0.0.1:${port}/`,
        model: "sample-model",
        api_key_env: "SAMPLE_MODEL_KEY",
        timeout_ms: 500,
      }),
    };
  };
  const request = {
    query: "fix max",
    files: [{ path: "max.js", text: DEFECTIVE_SOURCE }],
  };
  const logText = (): string =>
    readdirSync(logs)
      .map((file) => readFileSync(join(logs, file), "utf8"))
      .join("");

  it("asks once, logs everything but the key", async () => {
    const { config, requests } = await service(200);
    expect(await new ModelEditor(config, logs).propose(request)).toEqual(FIX);

    expect(requests).toHaveLength(1);
    expect(requests[0]).toContain(KEY);
    expect(requests[0]).toContain("fix max");
    const log = logText();
    expect(log).toContain("model-as-served");
    expect(log).toContain("fix max");
    expect(log).not.toContain(KEY);
  });

  it("reports an error, a timeout and an answer that was cut off", async () => {
    const failing = await service(500);
    await expect(
      new ModelEditor(failing.config, logs).propose(request),
    ).rejects.toThrow("500");
    server?.close();

    const silent = await service("silent");
    await expect(
      new ModelEditor(silent.config, logs).propose(request),
    ).rejects.toThrow();
    server?.closeAllConnections();
    server?.close();

    const cut = await service(200, "{", "max_tokens");
    await expect(
      new ModelEditor(cut.config, logs).propose(request),
    ).rejects.toThrow("cut off");
    expect(logText()).toContain('"error"');
  });

  it("stops without a key and refuses to send one without encryption", async () => {
    const { config } = await service(200);
    delete process.env.SAMPLE_MODEL_KEY;
    await expect(
      new ModelEditor(config, logs).propose(request),
    ).rejects.toThrow("SAMPLE_MODEL_KEY is empty");
    expect(
      modelEditorConfigSchema.safeParse({
        via: "http",
        model: "m",
        url: "http://example.com/",
      }).success,
    ).toBe(false);
  });

  const command = (code: string, timeout = 20_000): ModelEditor =>
    new ModelEditor(
      {
        via: "command",
        command: "node",
        args: ["-e", code],
        timeout_ms: timeout,
      },
      logs,
    );

  it("can ask a program that prints the answer", async () => {
    const answer = JSON.stringify(JSON.stringify(FIX));
    const code = `let t = ""; process.stdin.on("data", (c) => (t += c)).on("end", () => console.log(JSON.stringify({ result: t.includes("fix max") ? ${answer} : "", is_error: false })))`;
    expect(await command(code).propose(request)).toEqual(FIX);
  });

  it("reports a program that fails, hangs or reports an error", async () => {
    await expect(command("process.exit(3)").propose(request)).rejects.toThrow(
      "exit code 3",
    );
    await expect(
      command("setInterval(() => {}, 1000)", 300).propose(request),
    ).rejects.toThrow("stopped after");
    await expect(
      command(
        'console.log(JSON.stringify({ result: "limit", is_error: true }))',
      ).propose(request),
    ).rejects.toThrow("reported an error");
  });

  it("reads JSON with text around it and refuses anything else", () => {
    expect(
      parseAnswer(`Here it is:\n\`\`\`json\n${JSON.stringify(FIX)}\n\`\`\``),
    ).toEqual(FIX);
    for (const answer of [
      "no",
      '{"edits": []}',
      '{"edits": [{"path": "a", "run": "x"}]}',
    ]) {
      expect(() => parseAnswer(answer)).toThrow();
    }
  });
});
