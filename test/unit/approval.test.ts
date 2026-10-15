import { mkdtempSync, readFileSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  BuilderSubagent,
  ExpertOrchestrator,
  ReviewerSubagent,
  TesterSubagent,
  VerifierSubagent,
} from "../../src/agents/index.js";
import { createCliProgram } from "../../src/cli.js";
import { askPerson } from "../../src/cli/commands/approvals.js";
import { ServiceContainer } from "../../src/core/container.js";
import type { ProposedChange } from "../../src/editor/index.js";
import { EvidenceCollector } from "../../src/evidence/index.js";
import {
  approvalRisks,
  D3WorkflowEngine,
  D3WorkflowExecutor,
  FileApprovalStore,
  type ApprovalMode,
  type D3WorkflowChange,
  type D3WorkflowExecutionResult,
} from "../../src/workflow/index.js";
import { unifiedDiff, Workspace } from "../../src/workspace/index.js";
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
const OTHER_FIX: ProposedChange = {
  tests: [],
  edits: [{ path: "max.js", find: "a < b", replace: "b < a" }],
};
const startFolder = process.cwd();

let project: SampleProject;
beforeEach(() => {
  project = createSampleProject(DEFECTIVE_SOURCE);
  process.chdir(project.root);
});
afterEach(() => {
  process.chdir(startFolder);
  project.remove();
});

const store = new FileApprovalStore();
const source = (): string => readFileSync(join(project.root, "max.js"), "utf8");

const run = async (
  mode: ApprovalMode,
  change: ProposedChange = FIX,
  kind: "patch" | "model" = "patch",
): Promise<D3WorkflowExecutionResult> => {
  const workspace = new Workspace({
    root: project.root,
    editor: { kind, propose: async () => change },
  });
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
      approval: { mode, store },
      evidence: new EvidenceCollector({
        root: workspace.root,
        checks: [NODE_TEST_CHECK],
        coverageFile: "coverage/lcov.info",
      }),
    },
  );
  try {
    return await executor.execute({
      plan: new D3WorkflowEngine().plan({
        sessionId: "s1",
        query: "fix max",
        workflowMode: "static",
      }),
    });
  } finally {
    workspace.dispose();
  }
};

const command = async (
  args: string[],
  ask?: (question: string) => Promise<string>,
): Promise<string> => {
  let output = "";
  await createCliProgram({
    container: new ServiceContainer(),
    stdout: {
      write: (chunk: string) => {
        output += chunk;
        return true;
      },
    },
    ...(ask !== undefined ? { ask } : {}),
  }).parseAsync(["node", "agent-p", ...args]);
  return output;
};
const approve = async (): Promise<void> => {
  await command(
    ["agents:approve", "s1"],
    async (question) => /Type (\w+) to approve/u.exec(question)?.[1] ?? "",
  );
};

describe("approval before delivery", () => {
  it("waits, and delivers after a person approved the diff", async () => {
    const waiting = await run("always");
    expect(waiting.status).toBe("waiting_approval");
    expect(waiting.change?.delivered).toBe(false);
    expect(source()).toBe(DEFECTIVE_SOURCE);
    expect((await run("always")).status).toBe("waiting_approval");

    await approve();
    expect((await run("always")).status).toBe("completed");
    expect(source()).toBe(CORRECT_SOURCE);
  });

  it("cancels the approval when the diff changes", async () => {
    await run("always");
    await approve();
    const other = await run("always", OTHER_FIX);
    expect(other.status).toBe("waiting_approval");
    expect(source()).toBe(DEFECTIVE_SOURCE);
    expect(store.load("s1")?.decision).toBeUndefined();
  });

  it("uses an approval only once", async () => {
    await run("always");
    await approve();
    await run("always");
    project.write("max.js", DEFECTIVE_SOURCE);
    expect((await run("always")).status).toBe("waiting_approval");
  });

  it("blocks a rejected change", async () => {
    await run("always");
    await command(["agents:reject", "s1"]);
    const result = await run("always");
    expect(result.status).toBe("blocked");
    expect(result.blockedBy?.reasonCode).toBe("approval_rejected");
    expect(source()).toBe(DEFECTIVE_SOURCE);
  });

  it("does not ask about a change that failed a condition", async () => {
    const result = await run("always", {
      tests: [],
      edits: [{ path: "max.js", find: "a < b", replace: "a <= b" }],
    });
    expect(result.status).toBe("blocked");
    expect(store.load("s1")).toBeUndefined();
  });

  it("asks on risk only when there is one", async () => {
    expect((await run("on_risk", FIX, "model")).status).toBe(
      "waiting_approval",
    );
    expect((await run("on_risk")).status).toBe("completed");
  });
});

describe("agents:approve", () => {
  it("shows the diff and needs the right text", async () => {
    await run("always");
    let shown = "";
    await expect(
      command(["agents:approve", "s1"], async (question) => {
        shown = question;
        return "yes";
      }),
    ).rejects.toThrow("Not approved");
    expect(shown).toContain("+  if (a > b) {");
    expect(store.load("s1")?.decision).toBeUndefined();
  });

  it("asks nobody when there is no terminal", async () => {
    const terminal = process.stdin.isTTY;
    process.stdin.isTTY = false;
    try {
      await expect(askPerson("?")).rejects.toThrow("person at a terminal");
    } finally {
      process.stdin.isTTY = terminal;
    }
  });

  it("does not mix up sessions with similar names", async () => {
    const folder = realpathSync(mkdtempSync(join(tmpdir(), "approvals-")));
    try {
      const files = new FileApprovalStore(folder);
      files.save({
        version: 1,
        sessionId: "a/b",
        subject: "0".repeat(64),
        reasons: [],
        requestedAt: 1,
      });
      expect(files.load("a/b")?.sessionId).toBe("a/b");
      expect(files.load("a_b")).toBeUndefined();
    } finally {
      rmSync(folder, { recursive: true, force: true });
    }
    await expect(command(["agents:reject", "none"])).rejects.toThrow(
      "Nothing waits",
    );
  });
});

describe("approvalRisks", () => {
  const change = (
    files: readonly string[],
    after: string | null = "y\n",
  ): D3WorkflowChange => ({
    source: "patch",
    files,
    diff: files.map((file) => unifiedDiff(file, "x\n", after)).join(""),
    diffSha256: "",
    delivered: false,
  });

  it("names every reason", () => {
    expect(approvalRisks(change(["src/a.js"]), "low")).toEqual([]);
    expect(approvalRisks(undefined, "medium")).toEqual(["review_medium"]);
    expect(approvalRisks(change(["a.js"], null), undefined)).toEqual([
      "deletes_file",
    ]);
    expect(
      approvalRisks(change(["1", "2", "3", "4", "5", "6"]), undefined),
    ).toEqual(["many_files"]);
    for (const file of [
      "package.json",
      "pnpm-lock.yaml",
      ".github/workflows/ci.yml",
      "Dockerfile",
      "vitest.config.ts",
      "bin/run.sh",
    ]) {
      expect(approvalRisks(change([file]), undefined)).toEqual([
        "sensitive_file",
      ]);
    }
  });
});
