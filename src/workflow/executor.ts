import {
  type AgentHandoffAnalysis,
  type AgentHandoffPayload,
  type BuilderPlanningResult,
  ExpertOrchestrator,
  type ReviewerAssessmentResult,
  type ScoutAnalysisResult,
  type TesterPlanningResult,
  validateAgentHandoffPayload,
  type VerifierAssessmentResult,
  type VerifierTrustInput,
} from "../agents/index.js";
import type { ProposedChange } from "../editor/index.js";
import type { EvidenceProvider, EvidenceRun } from "../evidence/index.js";
import {
  approvalRisks,
  type ApprovalMode,
  type ApprovalStore,
} from "./approval.js";
import type { D3WorkflowCheckpointStore } from "./checkpoint-store.js";
import {
  changedFilesOf,
  evaluateTransition,
  highestSeverity,
} from "./transitions.js";
import type {
  D3WorkflowCheckpoint,
  D3WorkflowChange,
  D3WorkflowCheckpointStatus,
  D3WorkflowEvidence,
  D3WorkflowExecutionRequest,
  D3WorkflowExecutionResult,
  D3WorkflowPhase,
  D3WorkflowPhaseArtifact,
  D3WorkflowPhaseExecutionResult,
  D3WorkflowPlan,
  D3WorkflowReindexRuntimeMetadata,
  D3WorkflowRuntimeContext,
  D3WorkflowRuntimeMetadata,
  D3WorkflowTransitionRecord,
} from "./types.js";

type Clock = () => number;

interface D3WorkflowRuntimeSubagents {
  readonly scout: {
    analyze(request: {
      handoff: AgentHandoffPayload;
    }): Promise<ScoutAnalysisResult>;
  };
  readonly builder: {
    plan(request: {
      handoff: AgentHandoffPayload;
    }): Promise<BuilderPlanningResult>;
  };
  readonly tester: {
    plan(request: {
      handoff: AgentHandoffPayload;
    }): Promise<TesterPlanningResult>;
  };
  readonly reviewer: {
    assess(request: {
      handoff: AgentHandoffPayload;
      diff?: string;
    }): Promise<ReviewerAssessmentResult>;
  };
  readonly verifier: {
    assess(request: {
      handoff: AgentHandoffPayload;
      trustInput?: Partial<VerifierTrustInput>;
      evidenceReasonCodes?: readonly string[];
    }): Promise<VerifierAssessmentResult>;
  };
}

/** Makes a change on a copy of the project; see src/workspace. */
export interface D3WorkflowChangeSession {
  applyTests(query: string, files: readonly string[]): Promise<void>;
  applyEdits(
    query: string,
    files: readonly string[],
  ): Promise<D3WorkflowChange>;
  record(): D3WorkflowChange;
  proposedChange(): ProposedChange | undefined;
  deliver(): D3WorkflowChange;
}

export interface D3WorkflowExecutorOptions {
  /**
   * Without it the builder only plans. With it, evidence must be measured on
   * the same copy, because nothing else says anything about the change.
   */
  readonly change?: D3WorkflowChangeSession;
  /** Runs the project's checks. Without it nothing is measured. */
  readonly evidence?: EvidenceProvider;
  /** Whether a person must decide before deliver, and where that is kept. */
  readonly approval?: {
    readonly mode: ApprovalMode;
    readonly store: ApprovalStore;
  };
  /** The change must start from a failing test. */
  readonly requireFailingTest?: boolean;
}

type EvidenceState = {
  -readonly [Key in keyof D3WorkflowEvidence]: D3WorkflowEvidence[Key];
};

const APPROVAL_REQUIRED = "approval_required";

const TESTED_PHASES: ReadonlySet<D3WorkflowPhase> = new Set([
  "implement-red",
  "build-green",
  "refactor",
  "review",
  "verify",
  "deliver",
]);

const completedArtifacts = (
  phaseResults: readonly D3WorkflowPhaseExecutionResult[],
): Map<D3WorkflowPhase, D3WorkflowPhaseArtifact> =>
  new Map(
    phaseResults.flatMap((entry) =>
      entry.status === "completed" && entry.artifact !== undefined
        ? [[entry.phase, entry.artifact] as const]
        : [],
    ),
  );

/** Same values in any key order. */
const sameTrustInput = (
  left: Partial<VerifierTrustInput>,
  right: Partial<VerifierTrustInput>,
): boolean => {
  const text = (value: Partial<VerifierTrustInput>): string =>
    JSON.stringify(Object.entries(value).sort(([a], [b]) => (a < b ? -1 : 1)));
  return text(left) === text(right);
};

const dedupe = (values: readonly string[]): string[] =>
  Array.from(new Set(values));

/** A saved run accepts at most this length. */
const MAX_ERROR_LENGTH = 500;

const toErrorMessage = (error: unknown): string =>
  (error instanceof Error ? error.message : String(error)).slice(
    0,
    MAX_ERROR_LENGTH,
  );

const extractBuilderFilePaths = (
  result: BuilderPlanningResult,
): readonly string[] =>
  result.plannedChanges.filter(
    (entry): entry is string => !entry.startsWith("domain:"),
  );

const upsertPhaseResult = (
  phaseResults: D3WorkflowPhaseExecutionResult[],
  nextResult: D3WorkflowPhaseExecutionResult,
): void => {
  const existingIndex = phaseResults.findIndex(
    (entry) => entry.order === nextResult.order,
  );

  if (existingIndex >= 0) {
    phaseResults[existingIndex] = nextResult;
  } else {
    phaseResults.push(nextResult);
  }

  phaseResults.sort((left, right) => left.order - right.order);
};

const computeCompletedPhases = (
  phaseResults: readonly D3WorkflowPhaseExecutionResult[],
): D3WorkflowPhase[] =>
  phaseResults
    .filter((entry) => entry.status === "completed")
    .map((entry) => entry.phase);

const computeFailures = (
  phaseResults: readonly D3WorkflowPhaseExecutionResult[],
): D3WorkflowPhaseExecutionResult[] =>
  phaseResults.filter((entry) => entry.status === "failed");

const normalizePhaseResult = (
  phaseResult: D3WorkflowPhaseExecutionResult,
): D3WorkflowPhaseExecutionResult => ({
  ...phaseResult,
  cacheHit: phaseResult.cacheHit ?? false,
  source: phaseResult.source ?? "runtime",
});

const sortByOrder = (
  phaseResults: readonly D3WorkflowPhaseExecutionResult[],
): D3WorkflowPhaseExecutionResult[] =>
  [...phaseResults].sort((left, right) => left.order - right.order);

const hasHintDrift = (
  requested: readonly string[],
  available: readonly string[],
): boolean => {
  if (requested.length === 0) {
    return false;
  }

  const availableSet = new Set(available);
  return requested.some((entry) => !availableSet.has(entry));
};

const deriveReindexMetadata = (input: {
  requested: boolean;
  plan: D3WorkflowPlan;
}): D3WorkflowReindexRuntimeMetadata => {
  if (!input.requested) {
    return { requested: false, applied: false };
  }

  const firstDesignPhase = input.plan.phases.find(
    (phasePlan) => phasePlan.stage === "design",
  );
  if (!firstDesignPhase) {
    return { requested: true, applied: false };
  }

  return {
    requested: true,
    applied: false,
    startPhaseOrder: firstDesignPhase.order,
    startPhase: firstDesignPhase.phase,
  };
};

const defaultRuntimeMetadata = (input: {
  useCache: boolean;
  reindexRequested: boolean;
  plan: D3WorkflowPlan;
}): D3WorkflowRuntimeMetadata => ({
  cache: {
    enabled: input.useCache,
    hits: 0,
    misses: 0,
  },
  reindex: deriveReindexMetadata({
    requested: input.reindexRequested,
    plan: input.plan,
  }),
});

const nextPhaseOrderFromPlan = (
  plan: D3WorkflowPlan,
  phaseResults: readonly D3WorkflowPhaseExecutionResult[],
): number => {
  for (const phasePlan of plan.phases) {
    const prior = phaseResults.find((entry) => entry.order === phasePlan.order);
    if (prior?.status !== "completed") {
      return phasePlan.order;
    }
  }

  return plan.phases.length + 1;
};

const checkpointStatusFor = (
  plan: D3WorkflowPlan,
  phaseResults: readonly D3WorkflowPhaseExecutionResult[],
): D3WorkflowCheckpointStatus => {
  const failures = computeFailures(phaseResults);
  const nextPhaseOrder = nextPhaseOrderFromPlan(plan, phaseResults);

  if (nextPhaseOrder > plan.phases.length) {
    return failures.length === 0 ? "completed" : "failed";
  }

  return "in_progress";
};

/**
 * Executes D3 workflow plans with checkpoint/resume support, caching, and reindexing capabilities.
 * Manages phase execution, context propagation, and resilience patterns.
 * @example
 * ```typescript
 * const executor = new D3WorkflowExecutor(expertOrchestrator, subagents, Date.now, checkpointStore);
 * const result = await executor.execute({
 *   plan: workflowPlan,
 *   sessionId: "session-123",
 *   continueOnFailure: false,
 *   useCache: true
 * });
 * ```
 */
export class D3WorkflowExecutor {
  constructor(
    private readonly expert: ExpertOrchestrator,
    private readonly subagents: D3WorkflowRuntimeSubagents,
    private readonly clock: Clock = Date.now,
    private readonly checkpointStore?: D3WorkflowCheckpointStore,
    private readonly options: D3WorkflowExecutorOptions = {},
  ) {
    if (options.change !== undefined && options.evidence === undefined) {
      throw new Error("A change can only be delivered with measured evidence");
    }
  }

  async execute(
    request: D3WorkflowExecutionRequest,
  ): Promise<D3WorkflowExecutionResult> {
    if (request.resumeSessionId !== undefined) {
      return this.resumeFromCheckpoint(request);
    }

    if (request.plan === undefined) {
      throw new Error("Workflow execution requires a plan for non-resume runs");
    }

    const continueOnFailure = request.continueOnFailure ?? false;
    const useCache = request.useCache ?? true;
    const requestFilePaths = dedupe(request.filePaths ?? []);
    const requestDomains = dedupe(request.domains ?? []);
    const runtime = defaultRuntimeMetadata({
      useCache,
      reindexRequested: request.reindex ?? false,
      plan: request.plan,
    });
    let phaseResults: D3WorkflowPhaseExecutionResult[] = [];
    let storedEvidence: D3WorkflowEvidence | undefined;
    let context: D3WorkflowRuntimeContext = {
      filePaths: requestFilePaths,
      domains: requestDomains,
    };

    if (this.checkpointStore && useCache) {
      const cachedCheckpoint = this.resolveReusableCheckpoint({
        plan: request.plan,
        requestFilePaths,
        requestDomains,
      });
      if (cachedCheckpoint) {
        const normalizedCachedPhases = sortByOrder(cachedCheckpoint.phases).map(
          normalizePhaseResult,
        );
        const sameSession =
          cachedCheckpoint.sessionId === request.plan.sessionId;
        storedEvidence = sameSession ? cachedCheckpoint.evidence : undefined;
        const cacheEligiblePhases = sameSession
          ? normalizedCachedPhases
          : this.selectCrossSessionPlanningPhases({
              plan: request.plan,
              phaseResults: normalizedCachedPhases,
            });
        phaseResults = this.applyReindexPolicy({
          phaseResults: cacheEligiblePhases,
          reindex: runtime.reindex,
          runtime,
        });

        const seededContext = sameSession
          ? cachedCheckpoint.context
          : this.rebuildContextFromPhaseArtifacts({
              plan: request.plan,
              phaseResults,
              context,
            });
        context = {
          ...seededContext,
          filePaths: dedupe([...seededContext.filePaths, ...context.filePaths]),
          domains: dedupe([...seededContext.domains, ...context.domains]),
        };
      }
    }

    return this.executeInternal({
      plan: request.plan,
      phaseResults,
      context,
      continueOnFailure,
      resumed: false,
      runtime,
      ...(storedEvidence !== undefined ? { storedEvidence } : {}),
      ...(request.verifierTrustInput !== undefined
        ? { verifierTrustInput: request.verifierTrustInput }
        : {}),
    });
  }

  private async resumeFromCheckpoint(
    request: D3WorkflowExecutionRequest,
  ): Promise<D3WorkflowExecutionResult> {
    if (!this.checkpointStore) {
      throw new Error("Workflow checkpoint store is not configured");
    }

    const sessionId = request.resumeSessionId;
    if (sessionId === undefined) {
      throw new Error("Missing resume session identifier");
    }

    const checkpoint = this.checkpointStore.load(sessionId);
    if (!checkpoint) {
      throw new Error(
        `No workflow checkpoint found for session '${sessionId}'`,
      );
    }

    const useCache = request.useCache ?? true;
    const runtime = defaultRuntimeMetadata({
      useCache,
      reindexRequested: request.reindex ?? false,
      plan: checkpoint.plan,
    });
    const phaseResults = sortByOrder(checkpoint.phases).map(
      normalizePhaseResult,
    );
    const nextPhaseResults = this.applyReindexPolicy({
      phaseResults,
      reindex: runtime.reindex,
      runtime,
    });

    return this.executeInternal({
      plan: checkpoint.plan,
      phaseResults: nextPhaseResults,
      context: checkpoint.context,
      continueOnFailure:
        request.continueOnFailure ?? checkpoint.continueOnFailure,
      resumed: true,
      runtime,
      ...(checkpoint.evidence !== undefined
        ? { storedEvidence: checkpoint.evidence }
        : {}),
      ...(request.verifierTrustInput !== undefined
        ? { verifierTrustInput: request.verifierTrustInput }
        : {}),
    });
  }

  private async executeInternal(input: {
    plan: D3WorkflowPlan;
    phaseResults: D3WorkflowPhaseExecutionResult[];
    context: D3WorkflowRuntimeContext;
    continueOnFailure: boolean;
    runtime: D3WorkflowRuntimeMetadata;
    verifierTrustInput?: Partial<VerifierTrustInput>;
    resumed: boolean;
    storedEvidence?: D3WorkflowEvidence;
  }): Promise<D3WorkflowExecutionResult> {
    const evidence = this.prepareEvidence({
      phaseResults: input.phaseResults,
      ...(input.storedEvidence !== undefined
        ? { stored: input.storedEvidence }
        : {}),
      ...(input.verifierTrustInput !== undefined
        ? { supplied: input.verifierTrustInput }
        : {}),
    });
    const transitions: D3WorkflowTransitionRecord[] = [];
    const orderedPlans = [...input.plan.phases].sort(
      (left, right) => left.order - right.order,
    );

    let currentFilePaths = dedupe(input.context.filePaths);
    let currentDomains = dedupe(input.context.domains);
    let currentAnalysis = input.context.analysis;
    let parentHandoffId = input.context.parentHandoffId;

    for (const [index, phasePlan] of orderedPlans.entries()) {
      const previousPlan = orderedPlans[index - 1];
      if (previousPlan !== undefined) {
        let record = this.checkTransition({
          from: previousPlan.phase,
          to: phasePlan.phase,
          plan: input.plan,
          phaseResults: input.phaseResults,
          filePaths: currentFilePaths,
          domains: currentDomains,
          evidence,
          earlier: transitions,
        });
        if (phasePlan.phase === "deliver" && record.outcome !== "not_met") {
          record = this.checkApproval(record, input, evidence);
        }
        transitions.push(record);
        if (record.outcome === "not_met") {
          // A result saved for this phase was made under other conditions.
          this.dropPhasesFrom(input.phaseResults, phasePlan.order);
          if (!input.continueOnFailure || phasePlan.phase === "deliver") {
            break;
          }
        }
      }

      const prior = input.phaseResults.find(
        (entry) => entry.order === phasePlan.order,
      );
      const reindexedPhase =
        input.runtime.reindex.requested &&
        input.runtime.reindex.startPhaseOrder !== undefined &&
        phasePlan.order >= input.runtime.reindex.startPhaseOrder;
      if (prior?.status === "completed") {
        const cachedPrior: D3WorkflowPhaseExecutionResult = {
          ...prior,
          cacheHit: true,
          source:
            input.runtime.reindex.requested &&
            input.runtime.reindex.startPhaseOrder !== undefined &&
            prior.order >= input.runtime.reindex.startPhaseOrder
              ? "reindexed"
              : "cache",
        };
        upsertPhaseResult(input.phaseResults, cachedPrior);
        input.runtime.cache.hits += 1;
        parentHandoffId = prior.handoffId;
        if (prior.artifact !== undefined) {
          const updated = this.updateContextFromArtifact({
            phase: prior.phase,
            artifact: prior.artifact,
            currentFilePaths,
            currentDomains,
            ...(currentAnalysis !== undefined ? { currentAnalysis } : {}),
          });
          currentFilePaths = updated.filePaths;
          currentDomains = updated.domains;
          currentAnalysis = updated.analysis;
        }
        continue;
      }

      const startedAt = this.clock();
      let handoffForPhase: AgentHandoffPayload | undefined;
      let rejectedArtifact: D3WorkflowPhaseArtifact | undefined;

      try {
        const handoff = this.createPhaseHandoff({
          phase: phasePlan.phase,
          sessionId: input.plan.sessionId,
          query: input.plan.query,
          filePaths: currentFilePaths,
          domains: currentDomains,
          attempt: phasePlan.order,
          ...(parentHandoffId !== undefined ? { parentHandoffId } : {}),
          ...(currentAnalysis !== undefined
            ? { analysis: currentAnalysis }
            : {}),
        });
        handoffForPhase = handoff;

        const artifact = await this.executePhase(
          phasePlan.phase,
          handoff,
          evidence,
          input.phaseResults,
        );
        if (
          (phasePlan.phase === "verify" || phasePlan.phase === "deliver") &&
          "gateDecision" in artifact &&
          artifact.gateDecision === "fail"
        ) {
          rejectedArtifact = artifact;
          throw new Error("verification_failed");
        }
        if (phasePlan.phase === "deliver") {
          this.options.change?.deliver();
          this.useApproval(input.plan.sessionId);
        }

        const endedAt = this.clock();
        upsertPhaseResult(input.phaseResults, {
          order: phasePlan.order,
          stage: phasePlan.stage,
          phase: phasePlan.phase,
          agent: phasePlan.agent,
          status: "completed",
          startedAt,
          endedAt,
          handoffId: handoff.handoffId,
          ...(handoff.parentHandoffId !== undefined
            ? { parentHandoffId: handoff.parentHandoffId }
            : {}),
          cacheHit: false,
          source: reindexedPhase ? "reindexed" : "runtime",
          ...(reindexedPhase ? { reindexApplied: true } : {}),
          artifact,
        });
        if (reindexedPhase) {
          input.runtime.reindex.applied = true;
        }
        input.runtime.cache.misses += 1;

        const updated = this.updateContextFromArtifact({
          phase: phasePlan.phase,
          artifact,
          currentFilePaths,
          currentDomains,
          ...(currentAnalysis !== undefined ? { currentAnalysis } : {}),
        });
        currentFilePaths = updated.filePaths;
        currentDomains = updated.domains;
        currentAnalysis = updated.analysis;
        parentHandoffId = handoff.handoffId;

        this.saveCheckpoint({
          plan: input.plan,
          continueOnFailure: input.continueOnFailure,
          phaseResults: input.phaseResults,
          context: {
            filePaths: currentFilePaths,
            domains: currentDomains,
            ...(currentAnalysis !== undefined
              ? { analysis: currentAnalysis }
              : {}),
            ...(parentHandoffId !== undefined ? { parentHandoffId } : {}),
          },
          runtime: input.runtime,
          evidence,
        });
      } catch (error: unknown) {
        const endedAt = this.clock();
        upsertPhaseResult(input.phaseResults, {
          order: phasePlan.order,
          stage: phasePlan.stage,
          phase: phasePlan.phase,
          agent: phasePlan.agent,
          status: "failed",
          startedAt,
          endedAt,
          handoffId: handoffForPhase?.handoffId ?? `failed-${phasePlan.order}`,
          ...(handoffForPhase?.parentHandoffId !== undefined
            ? { parentHandoffId: handoffForPhase.parentHandoffId }
            : {}),
          cacheHit: false,
          source: reindexedPhase ? "reindexed" : "runtime",
          ...(reindexedPhase ? { reindexApplied: true } : {}),
          error: toErrorMessage(error),
          ...(rejectedArtifact !== undefined
            ? { artifact: rejectedArtifact }
            : {}),
        });
        if (reindexedPhase) {
          input.runtime.reindex.applied = true;
        }
        input.runtime.cache.misses += 1;

        this.saveCheckpoint({
          plan: input.plan,
          continueOnFailure: input.continueOnFailure,
          phaseResults: input.phaseResults,
          context: {
            filePaths: currentFilePaths,
            domains: currentDomains,
            ...(currentAnalysis !== undefined
              ? { analysis: currentAnalysis }
              : {}),
            ...(parentHandoffId !== undefined ? { parentHandoffId } : {}),
          },
          runtime: input.runtime,
          evidence,
        });

        if (!input.continueOnFailure) {
          break;
        }
      }
    }

    const failures = computeFailures(input.phaseResults);
    const failedPhase = failures[0]?.phase;
    const completedPhases = computeCompletedPhases(input.phaseResults);
    const checkpointStatus = checkpointStatusFor(
      input.plan,
      input.phaseResults,
    );
    const nextPhaseOrder = nextPhaseOrderFromPlan(
      input.plan,
      input.phaseResults,
    );

    this.saveCheckpoint({
      plan: input.plan,
      continueOnFailure: input.continueOnFailure,
      phaseResults: input.phaseResults,
      context: {
        filePaths: currentFilePaths,
        domains: currentDomains,
        ...(currentAnalysis !== undefined ? { analysis: currentAnalysis } : {}),
        ...(parentHandoffId !== undefined ? { parentHandoffId } : {}),
      },
      runtime: input.runtime,
      evidence,
    });
    const blockedBy = transitions.find((entry) => entry.outcome === "not_met");

    return {
      sessionId: input.plan.sessionId,
      query: input.plan.query,
      workflowMode: input.plan.workflowMode,
      effectiveWorkflowMode: input.plan.effectiveWorkflowMode,
      analysisMode: input.plan.analysisMode,
      status:
        failedPhase !== undefined
          ? "failed"
          : blockedBy === undefined
            ? "completed"
            : blockedBy.reasonCode === APPROVAL_REQUIRED
              ? "waiting_approval"
              : "blocked",
      phases: input.phaseResults,
      completedPhases,
      failures,
      transitions,
      ...(blockedBy !== undefined ? { blockedBy } : {}),
      evidence,
      ...(this.options.change !== undefined
        ? { change: this.options.change.record() }
        : {}),
      resume: {
        resumed: input.resumed,
        sessionId: input.plan.sessionId,
        nextPhaseOrder,
        checkpointStatus,
      },
      runtime: input.runtime,
      ...(failedPhase !== undefined ? { failedPhase } : {}),
    };
  }

  private saveCheckpoint(input: {
    plan: D3WorkflowPlan;
    continueOnFailure: boolean;
    phaseResults: readonly D3WorkflowPhaseExecutionResult[];
    context: D3WorkflowRuntimeContext;
    runtime: D3WorkflowRuntimeMetadata;
    evidence: D3WorkflowEvidence;
  }): void {
    if (!this.checkpointStore) {
      return;
    }

    const checkpoint: D3WorkflowCheckpoint = {
      sessionId: input.plan.sessionId,
      plan: input.plan,
      continueOnFailure: input.continueOnFailure,
      nextPhaseOrder: nextPhaseOrderFromPlan(input.plan, input.phaseResults),
      phases: [...input.phaseResults],
      failures: computeFailures(input.phaseResults),
      context: input.context,
      runtime: input.runtime,
      ...(input.evidence.source !== "none"
        ? { evidence: { ...input.evidence } }
        : {}),
      status: checkpointStatusFor(input.plan, input.phaseResults),
      updatedAt: this.clock(),
    };

    this.checkpointStore.save(checkpoint);
  }

  /** Decides the source of the values and drops results that no longer hold. */
  private prepareEvidence(input: {
    phaseResults: D3WorkflowPhaseExecutionResult[];
    stored?: D3WorkflowEvidence;
    supplied?: Partial<VerifierTrustInput>;
  }): EvidenceState {
    const supplied =
      input.supplied !== undefined && Object.keys(input.supplied).length > 0
        ? input.supplied
        : undefined;
    const provider = this.options.evidence;
    const dropPhases = (phases: ReadonlySet<D3WorkflowPhase>): void => {
      const first = input.phaseResults.find((entry) => phases.has(entry.phase));
      if (first !== undefined) {
        this.dropPhasesFrom(input.phaseResults, first.order);
      }
    };

    if (provider !== undefined) {
      if (supplied !== undefined) {
        throw new Error(
          "Supplied trust values cannot be combined with measured test evidence",
        );
      }
      const latest =
        input.stored?.verify ?? input.stored?.green ?? input.stored?.red;
      if (
        // A change is always made and tested anew, on a fresh copy.
        this.options.change === undefined &&
        input.stored !== undefined &&
        latest !== undefined &&
        latest.configSha256 === provider.configSha256 &&
        latest.treeSha256 === provider.treeSha256()
      ) {
        return { ...input.stored, source: "measured" };
      }
      dropPhases(TESTED_PHASES);
      return { source: "measured" };
    }

    const releasePhases = new Set<D3WorkflowPhase>(["verify", "deliver"]);
    if (supplied !== undefined) {
      if (!sameTrustInput(supplied, input.stored?.supplied ?? {})) {
        dropPhases(releasePhases);
      }
      return { source: "supplied", supplied };
    }
    if (input.stored?.source === "measured") {
      // Nothing can tell here whether the files are still the same.
      dropPhases(releasePhases);
      return { source: "none" };
    }
    return input.stored?.source === "supplied" &&
      input.phaseResults.some(
        (entry) => entry.phase === "verify" && entry.status === "completed",
      )
      ? { ...input.stored }
      : { source: "none" };
  }

  private dropPhasesFrom(
    phaseResults: D3WorkflowPhaseExecutionResult[],
    order: number,
  ): void {
    const kept = phaseResults.filter((entry) => entry.order < order);
    phaseResults.splice(0, phaseResults.length, ...kept);
  }

  private checkTransition(input: {
    from: D3WorkflowPhase;
    to: D3WorkflowPhase;
    plan: D3WorkflowPlan;
    phaseResults: readonly D3WorkflowPhaseExecutionResult[];
    filePaths: readonly string[];
    domains: readonly string[];
    evidence: D3WorkflowEvidence;
    earlier: readonly D3WorkflowTransitionRecord[];
  }): D3WorkflowTransitionRecord {
    const required = input.plan.phases.filter(
      (entry) => entry.phase !== "deliver",
    );
    const artifacts = completedArtifacts(input.phaseResults);
    const { red, green, verify } = input.evidence;
    const record = evaluateTransition(input.from, input.to, {
      query: input.plan.query,
      filePaths: input.filePaths,
      domains: input.domains,
      artifacts,
      goalCompletion:
        required.filter((entry) => artifacts.has(entry.phase)).length /
        Math.max(1, required.length),
      measured: input.evidence.source === "measured",
      requireFailingTest: this.options.requireFailingTest ?? false,
      ...(red !== undefined ? { red } : {}),
      ...(green !== undefined ? { green } : {}),
      ...(verify !== undefined ? { verify } : {}),
      currentTree: () => this.options.evidence?.treeSha256(),
    });

    const earlierMiss = input.earlier.find(
      (entry) => entry.outcome === "not_met",
    );
    // Going on after a failure collects results. It never releases anything.
    return input.to === "deliver" &&
      record.outcome !== "not_met" &&
      earlierMiss !== undefined
      ? {
          ...record,
          outcome: "not_met",
          reasonCode: "earlier_condition_not_met",
          detail: `${earlierMiss.from} to ${earlierMiss.to}: ${earlierMiss.condition}`,
        }
      : record;
  }

  /** Asks for a decision, or uses the one that was made on the same diff. */
  private checkApproval(
    record: D3WorkflowTransitionRecord,
    input: {
      plan: D3WorkflowPlan;
      phaseResults: readonly D3WorkflowPhaseExecutionResult[];
    },
    evidence: D3WorkflowEvidence,
  ): D3WorkflowTransitionRecord {
    const approval = this.options.approval;
    const artifacts = completedArtifacts(input.phaseResults);
    if (
      approval === undefined ||
      approval.mode === "off" ||
      artifacts.has("deliver")
    ) {
      return record;
    }
    const change = this.options.change?.record();
    const review = artifacts.get("review") as
      | ReviewerAssessmentResult
      | undefined;
    const risks = approvalRisks(
      change,
      highestSeverity((review?.findings ?? []).map((entry) => entry.severity)),
    );
    if (approval.mode === "on_risk" && risks.length === 0) {
      return record;
    }

    const subject = change?.diffSha256 ?? evidence.verify?.treeSha256;
    if (subject === undefined) {
      return {
        ...record,
        outcome: "not_met",
        reasonCode: "approval_without_evidence",
        detail: "There is nothing measured that a person could approve.",
      };
    }
    const { sessionId } = input.plan;
    const stored = approval.store.load(sessionId);
    const current =
      stored?.subject === subject && stored.usedAt === undefined
        ? stored
        : undefined;
    if (current?.decision?.outcome === "approved") {
      return { ...record, detail: `Approved: ${subject.slice(0, 12)}` };
    }
    if (current?.decision?.outcome === "rejected") {
      return {
        ...record,
        outcome: "not_met",
        reasonCode: "approval_rejected",
        detail: `Rejected: ${subject.slice(0, 12)}`,
      };
    }
    if (current === undefined) {
      const proposal = this.options.change?.proposedChange();
      approval.store.save({
        version: 1,
        sessionId,
        subject,
        reasons: approval.mode === "always" ? ["always", ...risks] : risks,
        requestedAt: this.clock(),
        ...(change !== undefined
          ? { source: change.source, diff: change.diff }
          : {}),
        ...(proposal !== undefined ? { proposal } : {}),
      });
    }
    return {
      ...record,
      outcome: "not_met",
      reasonCode: APPROVAL_REQUIRED,
      detail: `Waiting for a person: agents:approve ${sessionId}`,
    };
  }

  private useApproval(sessionId: string): void {
    const store = this.options.approval?.store;
    const record = store?.load(sessionId);
    if (record?.decision !== undefined && record.usedAt === undefined) {
      store?.save({ ...record, usedAt: this.clock() });
    }
  }

  private isReusableCheckpoint(
    checkpoint: D3WorkflowCheckpoint,
    plan: D3WorkflowPlan,
    requestHints: {
      filePaths: readonly string[];
      domains: readonly string[];
    },
  ): boolean {
    const samePhaseShape =
      checkpoint.plan.phases.length === plan.phases.length &&
      checkpoint.plan.phases.every(
        (phase, index) =>
          phase.order === plan.phases[index]?.order &&
          phase.stage === plan.phases[index]?.stage &&
          phase.phase === plan.phases[index]?.phase &&
          phase.agent === plan.phases[index]?.agent,
      );

    const sameSkippedPhases =
      checkpoint.plan.skippedPhases.length === plan.skippedPhases.length &&
      checkpoint.plan.skippedPhases.every(
        (phase, index) => phase === plan.skippedPhases[index],
      );

    const sameComplexity =
      checkpoint.plan.complexity.fileCount === plan.complexity.fileCount &&
      checkpoint.plan.complexity.patternCount === plan.complexity.patternCount;

    const hasFilePathDrift = hasHintDrift(
      requestHints.filePaths,
      checkpoint.context.filePaths,
    );
    const hasDomainDrift = hasHintDrift(
      requestHints.domains,
      checkpoint.context.domains,
    );

    return (
      checkpoint.plan.query === plan.query &&
      checkpoint.plan.workflowMode === plan.workflowMode &&
      checkpoint.plan.effectiveWorkflowMode === plan.effectiveWorkflowMode &&
      checkpoint.plan.analysisMode === plan.analysisMode &&
      sameComplexity &&
      samePhaseShape &&
      sameSkippedPhases &&
      !hasFilePathDrift &&
      !hasDomainDrift
    );
  }

  private resolveReusableCheckpoint(input: {
    plan: D3WorkflowPlan;
    requestFilePaths: readonly string[];
    requestDomains: readonly string[];
  }): D3WorkflowCheckpoint | undefined {
    if (!this.checkpointStore) {
      return undefined;
    }

    const sameSession = this.checkpointStore.load(input.plan.sessionId);
    if (
      sameSession &&
      this.isReusableCheckpoint(sameSession, input.plan, {
        filePaths: input.requestFilePaths,
        domains: input.requestDomains,
      })
    ) {
      return sameSession;
    }

    const crossSession = this.checkpointStore.loadReusable?.(input.plan);
    if (
      crossSession &&
      this.isReusableCheckpoint(crossSession, input.plan, {
        filePaths: input.requestFilePaths,
        domains: input.requestDomains,
      })
    ) {
      return crossSession;
    }

    return undefined;
  }

  private selectCrossSessionPlanningPhases(input: {
    plan: D3WorkflowPlan;
    phaseResults: readonly D3WorkflowPhaseExecutionResult[];
  }): D3WorkflowPhaseExecutionResult[] {
    const designOrders = new Set(
      input.plan.phases
        .filter((phasePlan) => phasePlan.stage === "design")
        .map((phasePlan) => phasePlan.order),
    );

    return input.phaseResults.filter(
      (phaseResult) =>
        phaseResult.status === "completed" &&
        designOrders.has(phaseResult.order),
    );
  }

  private applyReindexPolicy(input: {
    phaseResults: readonly D3WorkflowPhaseExecutionResult[];
    reindex: D3WorkflowReindexRuntimeMetadata;
    runtime: D3WorkflowRuntimeMetadata;
  }): D3WorkflowPhaseExecutionResult[] {
    if (
      !input.reindex.requested ||
      input.reindex.startPhaseOrder === undefined
    ) {
      return [...input.phaseResults];
    }

    const startPhaseOrder = input.reindex.startPhaseOrder;
    const filtered = input.phaseResults.filter(
      (entry) => entry.order < startPhaseOrder,
    );
    input.runtime.reindex.applied =
      filtered.length < input.phaseResults.length ||
      input.runtime.reindex.applied;
    return filtered;
  }

  private updateContextFromArtifact(input: {
    phase: D3WorkflowPhase;
    artifact: D3WorkflowPhaseArtifact;
    currentFilePaths: readonly string[];
    currentDomains: readonly string[];
    currentAnalysis?: AgentHandoffAnalysis;
  }): {
    filePaths: string[];
    domains: string[];
    analysis?: AgentHandoffAnalysis;
  } {
    if (
      input.phase === "understand" ||
      input.phase === "design" ||
      input.phase === "plan"
    ) {
      const analysis = input.artifact as ScoutAnalysisResult;
      return {
        filePaths: dedupe([
          ...input.currentFilePaths,
          ...analysis.relevantFiles,
        ]),
        domains: dedupe([...input.currentDomains, ...analysis.domains]),
        analysis,
      };
    }

    if (input.phase === "build-green" || input.phase === "refactor") {
      const builderResult = input.artifact as BuilderPlanningResult;
      return {
        filePaths: dedupe([
          ...input.currentFilePaths,
          ...extractBuilderFilePaths(builderResult),
        ]),
        domains: dedupe([...input.currentDomains]),
        ...(input.currentAnalysis !== undefined
          ? { analysis: input.currentAnalysis }
          : {}),
      };
    }

    return {
      filePaths: dedupe([...input.currentFilePaths]),
      domains: dedupe([...input.currentDomains]),
      ...(input.currentAnalysis !== undefined
        ? { analysis: input.currentAnalysis }
        : {}),
    };
  }

  private rebuildContextFromPhaseArtifacts(input: {
    plan: D3WorkflowPlan;
    phaseResults: readonly D3WorkflowPhaseExecutionResult[];
    context: D3WorkflowRuntimeContext;
  }): D3WorkflowRuntimeContext {
    let filePaths = dedupe(input.context.filePaths);
    let domains = dedupe(input.context.domains);
    let analysis = input.context.analysis;
    let parentHandoffId = input.context.parentHandoffId;

    const planByOrder = new Map(
      input.plan.phases.map((phasePlan) => [phasePlan.order, phasePlan]),
    );

    for (const phaseResult of sortByOrder(input.phaseResults)) {
      const phasePlan = planByOrder.get(phaseResult.order);
      if (!phasePlan || phaseResult.artifact === undefined) {
        continue;
      }

      const updated = this.updateContextFromArtifact({
        phase: phasePlan.phase,
        artifact: phaseResult.artifact,
        currentFilePaths: filePaths,
        currentDomains: domains,
        ...(analysis !== undefined ? { currentAnalysis: analysis } : {}),
      });
      filePaths = updated.filePaths;
      domains = updated.domains;
      analysis = updated.analysis;
      parentHandoffId = phaseResult.handoffId;
    }

    return {
      filePaths,
      domains,
      ...(analysis !== undefined ? { analysis } : {}),
      ...(parentHandoffId !== undefined ? { parentHandoffId } : {}),
    };
  }

  private createPhaseHandoff(input: {
    phase: D3WorkflowPhase;
    sessionId: string;
    query: string;
    filePaths: readonly string[];
    domains: readonly string[];
    parentHandoffId?: string;
    attempt: number;
    analysis?: AgentHandoffAnalysis;
  }): AgentHandoffPayload {
    const planningRequest = {
      sessionId: input.sessionId,
      query: input.query,
      filePaths: input.filePaths,
      domains: input.domains,
      attempt: input.attempt,
      ...(input.parentHandoffId !== undefined
        ? { parentHandoffId: input.parentHandoffId }
        : {}),
    };

    const handoff = (() => {
      if (
        input.phase === "understand" ||
        input.phase === "design" ||
        input.phase === "plan"
      ) {
        return this.expert.createScoutHandoff(planningRequest);
      }

      if (input.phase === "implement-red") {
        return this.expert.createTesterHandoff(planningRequest);
      }

      if (input.phase === "build-green" || input.phase === "refactor") {
        return this.expert.createBuilderHandoff(planningRequest);
      }

      if (input.phase === "review") {
        return this.expert.createReviewerHandoff(planningRequest);
      }

      return this.expert.createVerifierHandoff(planningRequest);
    })();

    const enriched =
      input.analysis === undefined
        ? handoff
        : { ...handoff, analysis: input.analysis };

    return validateAgentHandoffPayload(enriched);
  }

  private async executePhase(
    phase: D3WorkflowPhase,
    handoff: AgentHandoffPayload,
    evidence: EvidenceState,
    phaseResults: readonly D3WorkflowPhaseExecutionResult[],
  ): Promise<D3WorkflowPhaseArtifact> {
    const provider = this.options.evidence;
    const artifacts = completedArtifacts(phaseResults);
    const changedFiles = dedupe([
      ...handoff.filePaths,
      ...changedFilesOf(artifacts),
    ]);

    if (phase === "understand" || phase === "design" || phase === "plan") {
      return this.subagents.scout.analyze({ handoff });
    }

    if (phase === "implement-red") {
      const plan = await this.subagents.tester.plan({ handoff });
      await this.options.change?.applyTests(handoff.query, handoff.filePaths);
      if (provider !== undefined) {
        evidence.red = await provider.collect({ changedFiles });
      }
      return plan;
    }

    if (phase === "build-green" || phase === "refactor") {
      const planned = await this.subagents.builder.plan({ handoff });
      const change = await this.options.change?.applyEdits(
        handoff.query,
        handoff.filePaths,
      );
      const result: BuilderPlanningResult =
        change === undefined
          ? planned
          : {
              summary: `Builder changed ${change.files.length} files on a copy (${change.source}, diff ${change.diffSha256.slice(0, 12)})`,
              plannedChanges: change.files,
              risks: [],
            };
      if (provider !== undefined && phase === "build-green") {
        evidence.green = await provider.collect({
          changedFiles: dedupe([
            ...changedFiles,
            ...extractBuilderFilePaths(result),
          ]),
        });
      }
      return result;
    }

    if (phase === "review") {
      return this.subagents.reviewer.assess({
        handoff,
        ...(this.options.change !== undefined
          ? { diff: this.options.change.record().diff }
          : {}),
      });
    }

    if (provider !== undefined && phase === "verify") {
      evidence.verify = await provider.collect({
        changedFiles,
        requireRepeat: true,
        ...(evidence.green !== undefined ? { previous: evidence.green } : {}),
      });
    }

    const review = artifacts.get("review") as
      | ReviewerAssessmentResult
      | undefined;
    const reviewSeverity = highestSeverity([
      evidence.supplied?.reviewSeverity,
      ...(review?.findings ?? []).map((finding) => finding.severity),
    ]);
    const measured: EvidenceRun | undefined = evidence.verify;
    const trustInput: Partial<VerifierTrustInput> = {
      ...(evidence.supplied ?? {}),
      ...(measured?.trustInput ?? {}),
      ...(reviewSeverity !== undefined ? { reviewSeverity } : {}),
    };

    return this.subagents.verifier.assess({
      handoff,
      ...(Object.keys(trustInput).length > 0 ? { trustInput } : {}),
      ...(measured !== undefined
        ? { evidenceReasonCodes: measured.reasonCodes }
        : {}),
    });
  }
}
