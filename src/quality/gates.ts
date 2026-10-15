/** Default release limits, shared by the quality command and the workflow. */
export const DEFAULT_MIN_TRUST_SCORE = 0.75;
export const DEFAULT_MIN_GOAL_COMPLETION = 1;

export const TRUST_GATE_REASON_CODE = "trust_score_below_threshold" as const;
export const GOAL_GATE_REASON_CODE = "goal_completion_below_threshold" as const;

export interface ReleaseGateInput {
  readonly trustScore: number;
  readonly goalCompletion: number;
  readonly minTrustScore?: number;
  readonly minGoalCompletion?: number;
  readonly enforceTrustGate?: boolean;
  readonly enforceGoalGate?: boolean;
}

export interface ReleaseGateResult {
  readonly trustPassed: boolean;
  readonly goalPassed: boolean;
}

/** A value that is not a number never passes. */
export const evaluateReleaseGates = (
  input: ReleaseGateInput,
): ReleaseGateResult => ({
  trustPassed:
    input.enforceTrustGate === false ||
    input.trustScore >= (input.minTrustScore ?? DEFAULT_MIN_TRUST_SCORE),
  goalPassed:
    input.enforceGoalGate === false ||
    input.goalCompletion >=
      (input.minGoalCompletion ?? DEFAULT_MIN_GOAL_COMPLETION),
});
