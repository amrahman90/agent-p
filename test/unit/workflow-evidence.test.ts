import { afterEach, describe, expect, it, vi } from "vitest";

import {
  BuilderSubagent,
  ExpertOrchestrator,
  ReviewerSubagent,
  TesterSubagent,
  VerifierSubagent,
  type BuilderPlanningRequest,
  type ReviewerFinding,
} from "../../src/agents/index.js";
import {
  EvidenceCollector,
  type EvidenceCheckConfig,
} from "../../src/evidence/index.js";
import {
  D3WorkflowEngine,
  D3WorkflowExecutor,
  type D3WorkflowCheckpoint,
  type D3WorkflowExecutionResult,
  type D3WorkflowPhase,
  parseD3WorkflowCheckpoint,
} from "../../src/workflow/index.js";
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
afterEach(() => {
  for (const entry of projects.splice(0)) {
    entry.remove();
  }
});

const setup = (
  source: string,
  options: {
    onBuild?: (project: SampleProject, phase: number) => void;
    findings?: readonly ReviewerFinding[];
    measured?: boolean;
    checks?: readonly EvidenceCheckConfig[];
    onVerdict?: (project: SampleProject) => void;
  } = {},
) => {
  const project = createSampleProject(source);
  projects.push(project);
  const saved = new Map<string, string>();
  const builder = new BuilderSubagent();
  const reviewer = new ReviewerSubagent();
  const verifier = new VerifierSubagent();
  let builds = 0;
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
      builder: {
        plan: async (request: BuilderPlanningRequest) => {
          builds += 1;
          options.onBuild?.(project, builds);
          return builder.plan(request);
        },
      },
      tester: new TesterSubagent(),
      reviewer: {
        assess: async (request) => ({
          ...(await reviewer.assess(request)),
          ...(options.findings !== undefined
            ? { findings: options.findings }
            : {}),
        }),
      },
      verifier: {
        assess: async (request) => {
          const result = await verifier.assess(request);
          options.onVerdict?.(project);
          return result;
        },
      },
    },
    Date.now,
    {
      // Through text and the schema, as the file store does it.
      load: (id): D3WorkflowCheckpoint | undefined => {
        const text = saved.get(id);
        return text === undefined
          ? undefined
          : parseD3WorkflowCheckpoint(JSON.parse(text));
      },
      save: (checkpoint) => {
        saved.set(checkpoint.sessionId, JSON.stringify(checkpoint));
      },
    },
    options.measured === false
      ? {}
      : {
          evidence: new EvidenceCollector({
            root: project.root,
            checks: options.checks ?? [NODE_TEST_CHECK],
            coverageFile: "coverage/lcov.info",
          }),
        },
  );
  const plan = (workflowMode: "static" | "quick") =>
    new D3WorkflowEngine().plan({
      sessionId: "session",
      query: "fix max",
      workflowMode,
    });
  return { project, executor, plan };
};

const reached = (result: D3WorkflowExecutionResult): D3WorkflowPhase[] =>
  result.phases.map((entry) => entry.phase);

describe("workflow with measured evidence", () => {
  for (const mode of ["static", "quick"] as const) {
    it(`releases a correct program without supplied values (${mode})`, async () => {
      const { executor, plan } = setup(CORRECT_SOURCE);
      const result = await executor.execute({ plan: plan(mode) });

      expect(result.status).toBe("completed");
      expect(result.completedPhases.at(-1)).toBe("deliver");
      expect(result.evidence.source).toBe("measured");
      expect(result.evidence.verify?.trustInput.testPassRate).toBe(1);
      expect(result.blockedBy).toBeUndefined();
    });

    it(`does not release a defective program (${mode})`, async () => {
      const { executor, plan } = setup(DEFECTIVE_SOURCE);
      const result = await executor.execute({ plan: plan(mode) });

      expect(result.status).toBe("blocked");
      expect(result.blockedBy).toMatchObject({
        from: "build-green",
        reasonCode: "tests_not_passing",
      });
      expect(reached(result)).not.toContain("verify");
    });

    it(`never delivers with continue-on-failure (${mode})`, async () => {
      const { executor, plan } = setup(DEFECTIVE_SOURCE);
      const result = await executor.execute({
        plan: plan(mode),
        continueOnFailure: true,
      });

      expect(result.status).toBe("failed");
      expect(result.failedPhase).toBe("verify");
      expect(reached(result)).not.toContain("deliver");
    });
  }

  it("records a failing test before the change and passes after it", async () => {
    const { executor, plan } = setup(DEFECTIVE_SOURCE, {
      onBuild: (project) => project.write("max.js", CORRECT_SOURCE),
    });
    const result = await executor.execute({ plan: plan("static") });

    expect(result.status).toBe("completed");
    expect(result.evidence.red?.tests.failed).toBe(2);
    expect(result.evidence.green?.tests.failed).toBe(0);
  });

  it("collects later results after a miss, but does not deliver them", async () => {
    // Tests fail after build-green; refactor then corrects the program.
    const { executor, plan } = setup(DEFECTIVE_SOURCE, {
      onBuild: (project, build) => {
        if (build === 2) {
          project.write("max.js", CORRECT_SOURCE);
        }
      },
    });
    const result = await executor.execute({
      plan: plan("static"),
      continueOnFailure: true,
    });

    expect(result.completedPhases).toContain("verify");
    expect(result.status).toBe("blocked");
    expect(result.transitions.at(-1)?.reasonCode).toBe(
      "earlier_condition_not_met",
    );
    expect(reached(result)).not.toContain("deliver");
  });

  it("measures again when the refactor phase breaks the program", async () => {
    const { executor, plan } = setup(CORRECT_SOURCE, {
      onBuild: (project, build) => {
        if (build === 2) {
          project.write("max.js", DEFECTIVE_SOURCE);
        }
      },
    });
    const result = await executor.execute({ plan: plan("static") });

    expect(result.status).toBe("failed");
    expect(result.failedPhase).toBe("verify");
  });

  it("blocks when files change between the verdict and delivery", async () => {
    const { executor, plan } = setup(CORRECT_SOURCE, {
      onVerdict: (project) => project.write("max.js", DEFECTIVE_SOURCE),
    });
    const result = await executor.execute({ plan: plan("static") });

    expect(result.status).toBe("blocked");
    expect(result.blockedBy?.reasonCode).toBe("evidence_stale");
  });

  it("blocks on a critical review finding, and scores it", async () => {
    const findings: ReviewerFinding[] = [
      { severity: "critical", finding: "leaks a key", recommendedFix: "fix" },
    ];
    const first = setup(CORRECT_SOURCE, { findings });
    const blocked = await first.executor.execute({
      plan: first.plan("static"),
    });
    expect(blocked.status).toBe("blocked");
    expect(blocked.blockedBy?.reasonCode).toBe("review_not_approved");

    const second = setup(CORRECT_SOURCE, { findings });
    const scored = await second.executor.execute({
      plan: second.plan("static"),
      continueOnFailure: true,
    });
    const verdict = scored.phases.find((entry) => entry.phase === "verify");
    expect(JSON.stringify(verdict?.artifact)).toContain(
      "reviewSeverity=critical",
    );
    expect(scored.status).toBe("failed");
  });

  it("does not release when tests pass but another required check fails", async () => {
    const { executor, plan } = setup(CORRECT_SOURCE, {
      checks: [
        NODE_TEST_CHECK,
        {
          name: "lint",
          kind: "check",
          command: "node",
          args: ["-e", "process.exit(1)"],
          parser: "exit-code",
          required: true,
        },
      ],
    });
    const result = await executor.execute({ plan: plan("static") });

    expect(result.status).toBe("failed");
    expect(result.failedPhase).toBe("verify");
    expect(JSON.stringify(result.failures[0]?.artifact)).toContain(
      "required_check_failed",
    );
  });

  it("resumes after a block once the program is corrected", async () => {
    const { executor, plan, project } = setup(DEFECTIVE_SOURCE);
    await executor.execute({ plan: plan("static") });

    const unchanged = await executor.execute({ resumeSessionId: "session" });
    expect(unchanged.status).toBe("blocked");

    project.write("max.js", CORRECT_SOURCE);
    const corrected = await executor.execute({ resumeSessionId: "session" });
    expect(corrected.status).toBe("completed");
  });

  it("does not reuse a saved release for changed files", async () => {
    const { executor, plan, project } = setup(CORRECT_SOURCE);
    const first = await executor.execute({ plan: plan("static") });
    expect(first.status).toBe("completed");
    const same = await executor.execute({ plan: plan("static") });
    expect(same.runtime.cache.hits).toBe(9);

    project.write("max.js", DEFECTIVE_SOURCE);
    const changed = await executor.execute({ plan: plan("static") });
    expect(changed.status).toBe("blocked");
  });

  it("accepts and saves a long task", async () => {
    const { executor } = setup(CORRECT_SOURCE);
    const result = await executor.execute({
      plan: new D3WorkflowEngine().plan({
        sessionId: "long",
        query: "max\n".repeat(1_000),
        workflowMode: "static",
      }),
    });
    expect(result.status).toBe("completed");
  });

  it("refuses to mix supplied and measured values", async () => {
    const { executor, plan } = setup(DEFECTIVE_SOURCE);
    await expect(
      executor.execute({
        plan: plan("static"),
        verifierTrustInput: { testPassRate: 1 },
      }),
    ).rejects.toThrow("cannot be combined");
  });
});

describe("workflow without measured evidence", () => {
  const good = { testPassRate: 1, completeness: 1, evidenceQuality: 1 };

  it("fails without any value", async () => {
    const { executor, plan } = setup(CORRECT_SOURCE, { measured: false });
    const result = await executor.execute({ plan: plan("static") });

    expect(result.status).toBe("failed");
    expect(result.evidence.source).toBe("none");
  });

  it("marks supplied values, and does not reuse them for other values", async () => {
    const { executor, plan } = setup(CORRECT_SOURCE, { measured: false });
    const first = await executor.execute({
      plan: plan("static"),
      verifierTrustInput: good,
    });
    expect(first.status).toBe("completed");
    expect(first.evidence.source).toBe("supplied");

    const second = await executor.execute({
      plan: plan("static"),
      verifierTrustInput: { ...good, testPassRate: 0.5 },
    });
    expect(second.status).toBe("failed");
  });
});
