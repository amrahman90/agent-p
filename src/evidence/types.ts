import { z } from "zod";

export const evidenceParserSchema = z.enum(["tap", "vitest-json", "exit-code"]);
export type EvidenceParser = z.infer<typeof evidenceParserSchema>;

export const evidenceCheckConfigSchema = z
  .object({
    name: z.string().trim().min(1).max(64),
    /** "test" checks supply the test-pass rate; "check" covers lint, types, build. */
    kind: z.enum(["test", "check"]).default("check"),
    /** Started directly, never through a shell. "node" means the running Node.js. */
    command: z.string().trim().min(1).max(260),
    args: z.array(z.string().max(400)).max(50).default([]),
    parser: evidenceParserSchema.default("exit-code"),
    required: z.boolean().default(true),
  })
  .strict();
export type EvidenceCheckConfig = z.infer<typeof evidenceCheckConfigSchema>;

export const testCaseResultSchema = z.object({
  name: z.string(),
  status: z.enum(["passed", "failed", "skipped"]),
});
export type TestCaseResult = z.infer<typeof testCaseResultSchema>;

export const checkRecordSchema = z.object({
  name: z.string(),
  kind: z.enum(["test", "check"]),
  required: z.boolean(),
  command: z.array(z.string()),
  /** null: the command could not start, or was stopped before it ended. */
  exitCode: z.number().int().nullable(),
  startedAt: z.number().int().nonnegative(),
  endedAt: z.number().int().nonnegative(),
  timedOut: z.boolean(),
  outputTruncated: z.boolean(),
  outputSha256: z.string().optional(),
  treeSha256: z.string(),
  error: z.string().optional(),
  tests: z.array(testCaseResultSchema),
});
export type CheckRecord = z.infer<typeof checkRecordSchema>;

export const evidenceTrustInputSchema = z.object({
  testPassRate: z.number().min(0).max(1),
  completeness: z.number().min(0).max(1),
  evidenceQuality: z.number().min(0).max(1),
  coverage: z.number().min(0).max(1),
  reproducibility: z.number().min(0).max(1),
});

/** One measurement of the project, made by running its configured checks. */
export const evidenceRunSchema = z.object({
  /** Hash of the project files when the checks started. */
  treeSha256: z.string(),
  /** Hash of the configuration, so that other checks never reuse a result. */
  configSha256: z.string(),
  collectedAt: z.number().int().nonnegative(),
  checks: z.array(checkRecordSchema),
  tests: z.object({
    total: z.number().int().nonnegative(),
    passed: z.number().int().nonnegative(),
    failed: z.number().int().nonnegative(),
    skipped: z.number().int().nonnegative(),
  }),
  /** Hash of every test name and result, to compare two runs. */
  outcomeSha256: z.string(),
  coverageKnown: z.boolean(),
  trustInput: evidenceTrustInputSchema,
  isolation: z
    .object({
      level: z.enum(["none", "node", "container"]),
      image: z.string().optional(),
      imageId: z.string().optional(),
    })
    .optional(),
  /** Reasons for which this measurement cannot support a release. */
  reasonCodes: z.array(z.string()),
});
export type EvidenceRun = z.infer<typeof evidenceRunSchema>;

export interface EvidenceCollectRequest {
  /** Files the change touches; line coverage is measured on these. */
  readonly changedFiles: readonly string[];
  /** An earlier run on the same files, to compare results with. */
  readonly previous?: EvidenceRun;
  /** Run the checks again if no comparable earlier run was given. */
  readonly requireRepeat?: boolean;
}

export interface EvidenceProvider {
  readonly configSha256: string;
  collect(request: EvidenceCollectRequest): Promise<EvidenceRun>;
  treeSha256(): string;
}
