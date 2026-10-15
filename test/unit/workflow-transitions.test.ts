import { describe, expect, it } from "vitest";

import type { EvidenceRun } from "../../src/evidence/index.js";
import {
  D3WorkflowEngine,
  evaluateTransition,
  WORKFLOW_TRANSITIONS,
  type D3WorkflowPhase,
  type D3WorkflowPhaseArtifact,
  type TransitionContext,
} from "../../src/workflow/index.js";

const scout = {
  summary: "analysis",
  relevantFiles: ["max.js"],
  rankedFiles: [],
  domains: [],
  notes: [],
  risks: [],
};
const verdict = {
  summary: "verdict",
  trustScore: 0.95,
  threshold: 0.75,
  gateDecision: "pass" as const,
  checks: [],
  blockers: [],
};
const review = (severity?: "medium" | "high" | "critical") => ({
  summary: "review",
  findings:
    severity === undefined
      ? []
      : [{ severity, finding: "finding", recommendedFix: "fix" }],
});
const evidence = (
  passed: number,
  failed: number,
  treeSha256 = "tree",
): EvidenceRun => ({
  treeSha256,
  configSha256: "config",
  collectedAt: 1,
  checks: [
    {
      name: "unit",
      kind: "test",
      required: true,
      command: ["node"],
      exitCode: failed === 0 ? 0 : 1,
      startedAt: 1,
      endedAt: 2,
      timedOut: false,
      outputTruncated: false,
      treeSha256,
      tests: [],
    },
  ],
  tests: { total: passed + failed, passed, failed, skipped: 0 },
  outcomeSha256: "outcome",
  coverageKnown: true,
  trustInput: {
    testPassRate: passed / Math.max(1, passed + failed),
    completeness: 1,
    evidenceQuality: 1,
    coverage: 1,
    reproducibility: 1,
  },
  reasonCodes: [],
});
const context = (
  overrides: Partial<TransitionContext> = {},
  artifacts: Partial<Record<D3WorkflowPhase, D3WorkflowPhaseArtifact>> = {},
): TransitionContext => ({
  query: "fix max",
  filePaths: ["max.js"],
  domains: [],
  artifacts: new Map(
    Object.entries({
      design: scout,
      plan: scout,
      review: review("medium"),
      verify: verdict,
      ...artifacts,
    }) as [D3WorkflowPhase, D3WorkflowPhaseArtifact][],
  ),
  goalCompletion: 1,
  measured: true,
  requireFailingTest: false,
  red: evidence(1, 1),
  green: evidence(2, 0),
  verify: evidence(2, 0),
  currentTree: () => "tree",
  ...overrides,
});
const without = (phase: D3WorkflowPhase): TransitionContext => {
  const full = context();
  return {
    ...full,
    artifacts: new Map([...full.artifacts].filter(([name]) => name !== phase)),
  };
};
const unavailable: EvidenceRun = {
  ...evidence(0, 0),
  checks: evidence(0, 0).checks.map((check) => ({ ...check, exitCode: null })),
};

describe("workflow transitions", () => {
  it("defines every step that either mode plans", () => {
    const engine = new D3WorkflowEngine();
    for (const workflowMode of ["static", "quick"] as const) {
      const phases = engine
        .plan({ sessionId: "s", query: "q", workflowMode })
        .phases.map((entry) => entry.phase);
      for (const [index, to] of phases.slice(1).entries()) {
        expect(
          WORKFLOW_TRANSITIONS.some(
            (entry) => entry.from === phases[index] && entry.to === to,
          ),
        ).toBe(true);
      }
    }
    expect(WORKFLOW_TRANSITIONS).toHaveLength(10);
  });

  it("lets every step through when its condition is met", () => {
    for (const { from, to } of WORKFLOW_TRANSITIONS) {
      expect(evaluateTransition(from, to, context()).outcome).toBe("met");
    }
  });

  const blocked: [
    D3WorkflowPhase,
    D3WorkflowPhase,
    string,
    TransitionContext,
  ][] = [
    [
      "understand",
      "design",
      "requirements_missing",
      context({ filePaths: [], domains: [] }),
    ],
    ["understand", "plan", "requirements_missing", context({ query: "  " })],
    ["design", "plan", "design_missing", without("design")],
    ["plan", "implement-red", "plan_missing", without("plan")],
    [
      "plan",
      "implement-red",
      "plan_missing",
      context({}, { plan: { ...scout, relevantFiles: [] } }),
    ],
    [
      "implement-red",
      "build-green",
      "no_failing_test",
      context({ red: evidence(2, 0), requireFailingTest: true }),
    ],
    [
      "implement-red",
      "build-green",
      "evidence_command_unavailable",
      context({ red: unavailable }),
    ],
    [
      "build-green",
      "refactor",
      "tests_not_passing",
      context({ green: evidence(1, 1) }),
    ],
    ["build-green", "verify", "no_tests", context({ green: evidence(0, 0) })],
    ["review", "verify", "review_missing", without("review")],
    [
      "review",
      "verify",
      "review_not_approved",
      context({}, { review: review("high") }),
    ],
    [
      "review",
      "verify",
      "review_not_approved",
      context({}, { review: review("critical") }),
    ],
    ["verify", "deliver", "verification_failed", without("verify")],
    [
      "verify",
      "deliver",
      "verification_failed",
      context({}, { verify: { ...verdict, gateDecision: "fail" } }),
    ],
    [
      "verify",
      "deliver",
      "trust_score_below_threshold",
      context({}, { verify: { ...verdict, trustScore: 0.74 } }),
    ],
    [
      "verify",
      "deliver",
      "goal_completion_below_threshold",
      context({ goalCompletion: 0.9 }),
    ],
    [
      "verify",
      "deliver",
      "evidence_stale",
      context({ currentTree: () => "other" }),
    ],
    ["plan", "deliver", "undefined_transition", context()],
  ];
  for (const [from, to, reasonCode, input] of blocked) {
    it(`blocks ${from} to ${to}: ${reasonCode}`, () => {
      expect(evaluateTransition(from, to, input)).toMatchObject({
        outcome: "not_met",
        reasonCode,
      });
    });
  }

  it("records that no new test was written", () => {
    expect(
      evaluateTransition(
        "implement-red",
        "build-green",
        context({ red: evidence(2, 0) }),
      ),
    ).toMatchObject({
      outcome: "met",
      detail: "no new test: no test fails before the change",
    });
  });

  it("says when tests are not measured instead of assuming a result", () => {
    expect(
      evaluateTransition(
        "build-green",
        "refactor",
        context({ measured: false }),
      ).outcome,
    ).toBe("not_evaluated");
  });
});
