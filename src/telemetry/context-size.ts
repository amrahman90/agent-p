/** The four sizes of the design notes (KNOWLEDGE.md, E2.9 and F2). */
export const CONTEXT_SIZE_THRESHOLDS = Object.freeze({
  safe: 13_000,
  caution: 33_000,
  warning: 70_000,
  critical: 100_000,
});

export type ContextSizeLevel = keyof typeof CONTEXT_SIZE_THRESHOLDS;

export const getContextSizeLevel = (tokens: number): ContextSizeLevel => {
  if (tokens >= CONTEXT_SIZE_THRESHOLDS.critical) return "critical";
  if (tokens >= CONTEXT_SIZE_THRESHOLDS.warning) return "warning";
  if (tokens >= CONTEXT_SIZE_THRESHOLDS.caution) return "caution";
  return "safe";
};

/** One line of warning from the first size on. It never stops anything. */
export const describeContextSize = (tokens: number): string | undefined => {
  if (tokens < CONTEXT_SIZE_THRESHOLDS.safe) {
    return undefined;
  }
  const level = getContextSizeLevel(tokens);
  return `context size: about ${tokens} tokens (estimate), at or above ${CONTEXT_SIZE_THRESHOLDS[level]} (${level})`;
};
