import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";

import { z } from "zod";

import type { ReviewerSeverity } from "../agents/index.js";
import { proposedChangeSchema } from "../editor/index.js";
import type { D3WorkflowChange } from "./types.js";

export const approvalModeSchema = z.enum(["off", "on_risk", "always"]);
export type ApprovalMode = z.infer<typeof approvalModeSchema>;

export const approvalRecordSchema = z.object({
  version: z.literal(1),
  sessionId: z.string().min(1),
  /** Hash of the diff, or of the project files when nothing is changed. */
  subject: z.string().regex(/^[0-9a-f]{64}$/u),
  reasons: z.array(z.string()),
  requestedAt: z.number().int().nonnegative(),
  source: z.enum(["patch", "model"]).optional(),
  diff: z.string().optional(),
  /** Kept so that the approved change is delivered, not a new one. */
  proposal: proposedChangeSchema.optional(),
  decision: z
    .object({
      outcome: z.enum(["approved", "rejected"]),
      decidedAt: z.number().int().nonnegative(),
    })
    .optional(),
  /** An approval counts once. */
  usedAt: z.number().int().nonnegative().optional(),
});
export type ApprovalRecord = z.infer<typeof approvalRecordSchema>;

export interface ApprovalStore {
  load(sessionId: string): ApprovalRecord | undefined;
  save(record: ApprovalRecord): void;
}

export class FileApprovalStore implements ApprovalStore {
  constructor(private readonly folder = ".agent-p/approvals") {}

  load(sessionId: string): ApprovalRecord | undefined {
    const path = this.pathOf(sessionId);
    if (!existsSync(path)) {
      return undefined;
    }
    const record = approvalRecordSchema.parse(
      JSON.parse(readFileSync(path, "utf8")),
    );
    // Two names can lead to the same file; one must not approve the other.
    return record.sessionId === sessionId ? record : undefined;
  }

  save(record: ApprovalRecord): void {
    const path = this.pathOf(record.sessionId);
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, `${JSON.stringify(record, null, 2)}\n`, "utf8");
  }

  private pathOf(sessionId: string): string {
    return join(
      this.folder,
      `${sessionId.replace(/[^A-Za-z0-9_-]/gu, "_")}.json`,
    );
  }
}

const MANY_FILES = 5;
/** Files that decide what runs: packages, build, pipelines, scripts. */
const SENSITIVE_FILE =
  /(?:^|\/)(?:package\.json|[\w-]*lock[\w.-]*|\.github\/|\.gitlab-ci|Dockerfile|Makefile|[\w.-]*\.config\.[cm]?[jt]s)|\.(?:sh|ps1|ya?ml)$/iu;

/** Reasons for which a person should look at a change. */
export const approvalRisks = (
  change: D3WorkflowChange | undefined,
  severity: ReviewerSeverity | undefined,
): string[] => {
  const reasons: string[] = [];
  if (severity !== undefined && severity !== "low") {
    reasons.push(`review_${severity}`);
  }
  if (change === undefined) {
    return reasons;
  }
  if (change.source === "model") {
    reasons.push("written_by_model");
  }
  if (change.files.length > MANY_FILES) {
    reasons.push("many_files");
  }
  if (change.files.some((file) => SENSITIVE_FILE.test(file))) {
    reasons.push("sensitive_file");
  }
  if (/^\+\+\+ \/dev\/null$/mu.test(change.diff)) {
    reasons.push("deletes_file");
  }
  return reasons;
};
