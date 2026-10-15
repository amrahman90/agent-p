import { createHash } from "node:crypto";
import { readFileSync, realpathSync, statSync } from "node:fs";
import { isAbsolute, relative, resolve, sep } from "node:path";

import { parseLcov, parseTests } from "./parsers.js";
import { describeIsolation, runIsolated, type Isolation } from "./isolation.js";
import { DEFAULT_TREE_EXCLUDES, hashProjectTree } from "./tree-hash.js";
import type {
  CheckRecord,
  EvidenceCheckConfig,
  EvidenceCollectRequest,
  EvidenceProvider,
  EvidenceRun,
  TestCaseResult,
} from "./types.js";

export interface EvidenceCollectorOptions {
  readonly root: string;
  readonly checks: readonly EvidenceCheckConfig[];
  readonly timeoutMs?: number;
  readonly maxOutputBytes?: number;
  readonly coverageFile?: string;
  readonly isolation?: Isolation;
  readonly treeExcludes?: readonly string[];
  readonly clock?: () => number;
}

const DEFAULT_TIMEOUT_MS = 120_000;
const DEFAULT_MAX_OUTPUT_BYTES = 10 * 1024 * 1024;

const sha256 = (value: string): string =>
  createHash("sha256").update(value).digest("hex");

const share = (part: number, whole: number): number =>
  whole === 0 ? 0 : part / whole;

const testsOf = (checks: readonly CheckRecord[]): TestCaseResult[] =>
  checks.flatMap((check) =>
    check.kind === "test"
      ? check.tests.map((test) => ({
          ...test,
          name: `${check.name} > ${test.name}`,
        }))
      : [],
  );

/** Order is left out: files may be tested in parallel. */
const outcomeOf = (checks: readonly CheckRecord[]): string =>
  sha256(
    JSON.stringify([
      testsOf(checks)
        .map((test) => JSON.stringify([test.name, test.status]))
        .sort(),
      checks.map((check) => [check.name, check.exitCode]),
    ]),
  );

const isFullRecord = (check: CheckRecord): boolean =>
  check.command.length > 0 &&
  check.exitCode !== null &&
  check.endedAt >= check.startedAt &&
  check.outputSha256 !== undefined &&
  !check.outputTruncated &&
  check.treeSha256.length > 0;

/** Runs the project's own checks and turns the results into trust values. */
export class EvidenceCollector implements EvidenceProvider {
  readonly configSha256: string;

  private readonly root: string;

  private readonly excludes: readonly string[];

  private readonly isolation: Isolation;

  constructor(private readonly options: EvidenceCollectorOptions) {
    this.root = realpathSync(resolve(options.root));
    this.excludes = [...DEFAULT_TREE_EXCLUDES, ...(options.treeExcludes ?? [])];
    this.isolation = options.isolation ?? { level: "none" };
    this.configSha256 = sha256(
      JSON.stringify([
        options.checks,
        options.coverageFile ?? null,
        this.excludes,
        options.timeoutMs ?? DEFAULT_TIMEOUT_MS,
        options.maxOutputBytes ?? DEFAULT_MAX_OUTPUT_BYTES,
        this.isolation,
      ]),
    );
  }

  treeSha256(): string {
    return hashProjectTree(this.root, this.excludes);
  }

  async collect(request: EvidenceCollectRequest): Promise<EvidenceRun> {
    const clock = this.options.clock ?? Date.now;
    const treeSha256 = this.treeSha256();
    const coverageBefore = this.coverageStamp();
    const checks = await this.runChecks(treeSha256, clock);
    const coverage = this.readCoverage(coverageBefore, request.changedFiles);
    const outcomeSha256 = outcomeOf(checks);

    const previous =
      request.previous?.treeSha256 === treeSha256 &&
      request.previous.configSha256 === this.configSha256
        ? request.previous
        : undefined;
    let repeatedOutcome = previous?.outcomeSha256;
    if (repeatedOutcome === undefined && request.requireRepeat === true) {
      repeatedOutcome = outcomeOf(await this.runChecks(treeSha256, clock));
    }

    const tests = testsOf(checks);
    const count = (status: TestCaseResult["status"]): number =>
      tests.filter((test) => test.status === status).length;
    const required = checks.filter((check) => check.required);
    const reasonCodes: string[] = [];

    if (tests.length === 0) {
      reasonCodes.push("no_tests");
    }
    if (checks.some((check) => check.required && check.timedOut)) {
      reasonCodes.push("evidence_timeout");
    }
    if (required.some((check) => check.exitCode === null && !check.timedOut)) {
      reasonCodes.push("evidence_command_unavailable");
    }
    // Lint, type and build checks have no place in the score, so say it here.
    if (required.some((check) => (check.exitCode ?? 0) !== 0)) {
      reasonCodes.push("required_check_failed");
    }
    if (required.some((check) => check.outputTruncated)) {
      reasonCodes.push("evidence_output_truncated");
    }
    if (this.treeSha256() !== treeSha256) {
      // The checks themselves, or somebody else, changed the project.
      reasonCodes.push("evidence_stale");
    }
    const reproduced = repeatedOutcome === outcomeSha256;
    if (repeatedOutcome !== undefined && !reproduced) {
      reasonCodes.push("evidence_not_reproducible");
    }

    return {
      treeSha256,
      configSha256: this.configSha256,
      collectedAt: clock(),
      checks,
      tests: {
        total: tests.length,
        passed: count("passed"),
        failed: count("failed"),
        skipped: count("skipped"),
      },
      outcomeSha256,
      coverageKnown: coverage !== undefined,
      isolation: await describeIsolation(this.isolation, this.root),
      trustInput: {
        testPassRate: share(count("passed"), tests.length),
        completeness: share(
          required.filter((check) => check.exitCode !== null).length,
          required.length,
        ),
        evidenceQuality: share(
          checks.filter(isFullRecord).length,
          checks.length,
        ),
        coverage: coverage ?? 0,
        reproducibility: reproduced ? 1 : 0,
      },
      reasonCodes,
    };
  }

  private async runChecks(
    treeSha256: string,
    clock: () => number,
  ): Promise<CheckRecord[]> {
    const records: CheckRecord[] = [];
    for (const check of this.options.checks) {
      const startedAt = clock();
      const result = await runIsolated(check, this.root, this.isolation, {
        timeoutMs: this.options.timeoutMs ?? DEFAULT_TIMEOUT_MS,
        maxOutputBytes: this.options.maxOutputBytes ?? DEFAULT_MAX_OUTPUT_BYTES,
      });
      records.push({
        name: check.name,
        kind: check.kind,
        required: check.required,
        command: [check.command, ...check.args],
        exitCode: result.exitCode,
        startedAt,
        endedAt: clock(),
        timedOut: result.timedOut,
        outputTruncated: result.outputTruncated,
        outputSha256: result.outputSha256,
        treeSha256,
        ...(result.error !== undefined ? { error: result.error } : {}),
        tests:
          check.kind === "test" && result.exitCode !== null
            ? parseTests(
                check.parser,
                result.stdout,
                result.exitCode,
                check.name,
              )
            : [],
      });
    }
    return records;
  }

  private coveragePath(): string | undefined {
    return this.options.coverageFile === undefined
      ? undefined
      : resolve(this.root, this.options.coverageFile);
  }

  private coverageStamp(): string | undefined {
    const path = this.coveragePath();
    if (path === undefined) {
      return undefined;
    }
    try {
      const info = statSync(path, { bigint: true });
      return `${info.mtimeNs}:${info.ino}:${info.size}`;
    } catch {
      return "absent";
    }
  }

  /** Share of covered lines in the changed files, or undefined if unknown. */
  private readCoverage(
    before: string | undefined,
    changedFiles: readonly string[],
  ): number | undefined {
    const path = this.coveragePath();
    const after = this.coverageStamp();
    // A report that this run did not write says nothing about this run.
    if (path === undefined || after === "absent" || after === before) {
      return undefined;
    }

    const toRelative = (file: string): string =>
      (isAbsolute(file) ? relative(this.root, file) : file)
        .split(sep)
        .join("/")
        .replace(/\\/gu, "/")
        .replace(/^\.\//u, "");
    const report = new Map(
      Array.from(parseLcov(readFileSync(path, "utf8")), ([file, lines]) => [
        toRelative(file),
        lines,
      ]),
    );
    const files = Array.from(new Set(changedFiles.map(toRelative)))
      .map((file) => report.get(file))
      .filter((lines) => lines !== undefined);
    const total = files.reduce((sum, lines) => sum + lines.total, 0);
    if (total === 0) {
      return undefined;
    }
    return files.reduce((sum, lines) => sum + lines.covered, 0) / total;
  }
}
