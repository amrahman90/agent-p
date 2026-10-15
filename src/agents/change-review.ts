import { redactSecrets } from "../hooks/redact.js";
import type { ReviewerFinding } from "./types.js";

const TEST_FILE =
  /(?:^|\/)(?:tests?|__tests__)\/|\.(?:test|spec)\.[cm]?[jt]sx?$/iu;
const SKIPPED_TEST = /\b(?:it|test|describe)\.(?:skip|only|todo)\b/u;

/** Fixed rules on the lines of a diff. They do not judge if code is right. */
export const reviewDiff = (diff: string): ReviewerFinding[] => {
  const findings: ReviewerFinding[] = [];
  let path = "";
  let codeChanged = false;
  let testChanged = false;
  const seen = new Set<string>();
  const add = (kind: string, finding: ReviewerFinding): void => {
    if (!seen.has(`${kind}:${path}`)) {
      seen.add(`${kind}:${path}`);
      findings.push(finding);
    }
  };

  let inHeader = true;
  let remainingOld = 0;
  let remainingNew = 0;
  for (const line of diff.split("\n")) {
    if (line.startsWith("--- ") && inHeader) {
      path = line.slice(4).replace(/^a\//u, "");
      continue;
    }
    if (line.startsWith("+++ ") && inHeader) {
      const next = line.slice(4).replace(/^b\//u, "");
      path = next === "/dev/null" ? path : next;
      if (TEST_FILE.test(path)) {
        testChanged = true;
      } else {
        codeChanged = true;
      }
      continue;
    }
    if (line.startsWith("@@ ")) {
      inHeader = false;
      const counts = /^@@ -\d+,(\d+) \+\d+,(\d+) @@/u.exec(line);
      remainingOld = Number(counts?.[1] ?? 0);
      remainingNew = Number(counts?.[2] ?? 0);
      continue;
    }
    if (line.startsWith("\\")) {
      continue;
    }

    const added = line.startsWith("+");
    const removed = line.startsWith("-");
    if (!added) remainingOld -= 1;
    if (!removed) remainingNew -= 1;
    inHeader = remainingOld <= 0 && remainingNew <= 0;

    const text = line.slice(1);
    if (added && redactSecrets(text).count > 0) {
      add("secret", {
        severity: "critical",
        finding: `The change adds what looks like a secret to ${path}.`,
        recommendedFix: "Remove it and read it from the environment.",
        reasonCode: "change_adds_secret",
      });
    }
    if (TEST_FILE.test(path)) {
      if (removed && text.trim().length > 0) {
        add("test", {
          severity: "high",
          finding: `The change removes or alters lines of a test: ${path}.`,
          recommendedFix: "Keep existing tests, or let a person decide.",
          reasonCode: "change_alters_test",
        });
      }
      if (added && SKIPPED_TEST.test(text)) {
        add("skip", {
          severity: "high",
          finding: `The change skips tests in ${path}.`,
          recommendedFix: "Run all tests.",
          reasonCode: "change_skips_test",
        });
      }
    }
  }

  if (codeChanged && !testChanged) {
    findings.push({
      severity: "low",
      finding: "The change has no new or changed test.",
      recommendedFix: "Add a test that fails without the change.",
    });
  }
  return findings;
};
