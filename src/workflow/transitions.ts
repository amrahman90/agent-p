import type {
  BuilderPlanningResult,
  ReviewerAssessmentResult,
  ReviewerSeverity,
  ScoutAnalysisResult,
  VerifierAssessmentResult,
} from "../agents/index.js";
import type { EvidenceRun } from "../evidence/index.js";
import {
  evaluateReleaseGates,
  GOAL_GATE_REASON_CODE,
  TRUST_GATE_REASON_CODE,
} from "../quality/gates.js";
import type {
  D3WorkflowPhase,
  D3WorkflowPhaseArtifact,
  D3WorkflowTransitionRecord,
} from "./types.js";

/** What a condition may look at. It never sees a default value. */
export interface TransitionContext {
  readonly query: string;
  readonly filePaths: readonly string[];
  readonly domains: readonly string[];
  /** Results of phases that completed; a failed phase has none here. */
  readonly artifacts: ReadonlyMap<D3WorkflowPhase, D3WorkflowPhaseArtifact>;
  /** Completed phases before deliver / planned phases before deliver. */
  readonly goalCompletion: number;
  readonly measured: boolean;
  readonly requireFailingTest: boolean;
  readonly red?: EvidenceRun;
  readonly green?: EvidenceRun;
  readonly verify?: EvidenceRun;
  /** Hash of the project files now; read only where a condition needs it. */
  readonly currentTree: () => string | undefined;
}

type Outcome = Pick<
  D3WorkflowTransitionRecord,
  "outcome" | "reasonCode" | "detail"
>;

interface Transition {
  readonly from: D3WorkflowPhase;
  readonly to: D3WorkflowPhase;
  readonly condition: string;
  readonly check: (context: TransitionContext) => Outcome;
}

const met = (detail?: string): Outcome => ({
  outcome: "met",
  ...(detail !== undefined ? { detail } : {}),
});

const notMet = (reasonCode: string, detail: string): Outcome => ({
  outcome: "not_met",
  reasonCode,
  detail,
});

const NOT_MEASURED: Outcome = {
  outcome: "not_evaluated",
  reasonCode: "evidence_not_configured",
  detail: "No test evidence is measured; the verdict decides.",
};

const SEVERITY_ORDER: readonly ReviewerSeverity[] = [
  "low",
  "medium",
  "high",
  "critical",
];

/** Highest severity among the findings, or undefined without findings. */
export const highestSeverity = (
  severities: readonly (ReviewerSeverity | undefined)[],
): ReviewerSeverity | undefined =>
  SEVERITY_ORDER[
    Math.max(
      -1,
      ...severities.map((entry) =>
        entry === undefined ? -1 : SEVERITY_ORDER.indexOf(entry),
      ),
    )
  ];

const hasRequirements = (context: TransitionContext): Outcome =>
  context.query.trim().length > 0 &&
  context.filePaths.length + context.domains.length > 0
    ? met()
    : notMet(
        "requirements_missing",
        "The query is empty, or no file and no domain is known.",
      );

const hasDesign = (context: TransitionContext): Outcome =>
  context.artifacts.has("design")
    ? met()
    : notMet("design_missing", "There is no completed design result.");

const hasPlan = (context: TransitionContext): Outcome => {
  const plan = context.artifacts.get("plan") as ScoutAnalysisResult | undefined;
  const tasks =
    plan === undefined ? 0 : plan.relevantFiles.length + plan.domains.length;
  return tasks > 0
    ? met(`${tasks} files or domains to work on`)
    : notMet("plan_missing", "There is no plan with at least one task.");
};

const hasFailingTest = (context: TransitionContext): Outcome => {
  if (!context.measured) {
    return NOT_MEASURED;
  }
  const red = context.red;
  if (red === undefined) {
    return notMet("evidence_missing", "The tests did not run.");
  }
  if (red.checks.every((check) => check.exitCode === null)) {
    return notMet("evidence_command_unavailable", "No check could be run.");
  }
  if (red.tests.failed > 0) {
    return met(`${red.tests.failed} failing tests before the change`);
  }
  return context.requireFailingTest
    ? notMet("no_failing_test", "No test fails before the change.")
    : met("no new test: no test fails before the change");
};

const testsPass = (context: TransitionContext): Outcome => {
  if (!context.measured) {
    return NOT_MEASURED;
  }
  const green = context.green;
  if (green === undefined) {
    return notMet("evidence_missing", "The tests did not run.");
  }
  const { passed, total } = green.tests;
  if (total === 0) {
    return notMet("no_tests", "No test was found.");
  }
  return passed === total
    ? met(`${passed} of ${total} tests passed`)
    : notMet("tests_not_passing", `${passed} of ${total} tests passed`);
};

const reviewApproved = (context: TransitionContext): Outcome => {
  const review = context.artifacts.get("review") as
    | ReviewerAssessmentResult
    | undefined;
  if (review === undefined) {
    return notMet("review_missing", "There is no completed review.");
  }
  const severity = highestSeverity(
    review.findings.map((finding) => finding.severity),
  );
  return severity === "high" || severity === "critical"
    ? notMet("review_not_approved", `Highest finding: ${severity}`)
    : met(`Highest finding: ${severity ?? "none"}`);
};

const verificationPassed = (context: TransitionContext): Outcome => {
  const verdict = context.artifacts.get("verify") as
    | VerifierAssessmentResult
    | undefined;
  if (verdict === undefined || verdict.gateDecision !== "pass") {
    return notMet("verification_failed", "There is no passing verdict.");
  }
  const gates = evaluateReleaseGates({
    trustScore: verdict.trustScore,
    goalCompletion: context.goalCompletion,
  });
  if (!gates.trustPassed) {
    return notMet(TRUST_GATE_REASON_CODE, `Trust ${verdict.trustScore}`);
  }
  if (!gates.goalPassed) {
    return notMet(
      GOAL_GATE_REASON_CODE,
      `Goal completion ${context.goalCompletion.toFixed(3)}`,
    );
  }
  if (context.measured) {
    if (context.verify === undefined) {
      return notMet("evidence_missing", "The verdict has no test evidence.");
    }
    if (context.verify.treeSha256 !== context.currentTree()) {
      return notMet(
        "evidence_stale",
        "The project files changed after the tests ran.",
      );
    }
  }
  return met(`Trust ${verdict.trustScore}`);
};

/**
 * Every allowed step. The first eight come from the design notes; the last two
 * are the shortcuts of quick mode, which the notes do not describe.
 */
export const WORKFLOW_TRANSITIONS: readonly Transition[] = [
  {
    from: "understand",
    to: "design",
    condition: "has_requirements",
    check: hasRequirements,
  },
  { from: "design", to: "plan", condition: "has_design", check: hasDesign },
  { from: "plan", to: "implement-red", condition: "has_plan", check: hasPlan },
  {
    from: "implement-red",
    to: "build-green",
    condition: "tests_fail_or_no_new_test",
    check: hasFailingTest,
  },
  {
    from: "build-green",
    to: "refactor",
    condition: "tests_pass",
    check: testsPass,
  },
  { from: "refactor", to: "review", condition: "always", check: () => met() },
  {
    from: "review",
    to: "verify",
    condition: "review_approved",
    check: reviewApproved,
  },
  {
    from: "verify",
    to: "deliver",
    condition: "verification_passed_and_gates_open",
    check: verificationPassed,
  },
  {
    from: "understand",
    to: "plan",
    condition: "has_requirements",
    check: hasRequirements,
  },
  {
    from: "build-green",
    to: "verify",
    condition: "tests_pass",
    check: testsPass,
  },
];

export const evaluateTransition = (
  from: D3WorkflowPhase,
  to: D3WorkflowPhase,
  context: TransitionContext,
): D3WorkflowTransitionRecord => {
  const transition = WORKFLOW_TRANSITIONS.find(
    (entry) => entry.from === from && entry.to === to,
  );
  return {
    from,
    to,
    condition: transition?.condition ?? "undefined_transition",
    ...(transition?.check(context) ??
      notMet("undefined_transition", "The workflow has no such step.")),
  };
};

/** Files the builder names, used to measure coverage. */
export const changedFilesOf = (
  artifacts: ReadonlyMap<D3WorkflowPhase, D3WorkflowPhaseArtifact>,
): string[] =>
  (["build-green", "refactor"] as const).flatMap((phase) =>
    (
      (artifacts.get(phase) as BuilderPlanningResult | undefined)
        ?.plannedChanges ?? []
    ).filter((entry) => !entry.startsWith("domain:")),
  );
