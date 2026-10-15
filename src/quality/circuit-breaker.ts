export type CircuitState = "closed" | "open" | "half-open";

export interface CircuitBreakerOptions {
  readonly failureThreshold: number;
  /** Time after which one trial is allowed. 0: never, as within one run. */
  readonly recoveryTimeoutMs: number;
  readonly clock: () => number;
}

/** Stops calls after repeated failures; one trial decides about recovery. */
export class CircuitBreaker {
  private failures = 0;

  private openedAt: number | undefined;

  constructor(private readonly options: CircuitBreakerOptions) {}

  get state(): CircuitState {
    if (this.openedAt === undefined) {
      return "closed";
    }
    return this.options.recoveryTimeoutMs > 0 &&
      this.options.clock() - this.openedAt >= this.options.recoveryTimeoutMs
      ? "half-open"
      : "open";
  }

  isOpen(): boolean {
    return this.state === "open";
  }

  recordSuccess(): void {
    this.failures = 0;
    this.openedAt = undefined;
  }

  /** The count stays, so a failed trial opens the circuit for the full time. */
  recordFailure(): void {
    this.failures += 1;
    if (this.failures >= this.options.failureThreshold) {
      this.openedAt = this.options.clock();
    }
  }
}
