import type { EvidenceParser, TestCaseResult } from "./types.js";

const TAP_POINT = /^(\s*)(not ok|ok)\b(?:\s+\d+)?(?:\s+-)?\s*(.*)$/u;
/** `node --test` names a file by its path when no test in it ran. */
const TEST_FILE_NAME = /\.[cm]?[jt]sx?$/u;
const TAP_DIRECTIVE = /\s#\s*(skip|todo)\b.*$/iu;

/**
 * Reads TAP as written by `node --test`. A group's own line comes after the
 * lines of its members and is indented less, so only members are counted.
 */
export const parseTap = (output: string): TestCaseResult[] => {
  const pending: { indent: number; tests: TestCaseResult[] }[] = [];
  let yamlIndent: number | undefined;

  for (const line of output.split(/\r?\n/u)) {
    const trimmed = line.trim();
    const lineIndent = line.length - line.trimStart().length;
    if (yamlIndent !== undefined) {
      // Text inside a diagnostic block belongs to the program under test.
      if (trimmed === "..." && lineIndent === yamlIndent) {
        yamlIndent = undefined;
      }
      continue;
    }
    if (trimmed === "---") {
      yamlIndent = lineIndent;
      continue;
    }

    const match = TAP_POINT.exec(line);
    if (match === null) {
      continue;
    }
    const indent = (match[1] ?? "").length;
    const description = match[3] ?? "";
    const isSkipped = TAP_DIRECTIVE.test(` ${description}`);
    const name = ` ${description}`.replace(TAP_DIRECTIVE, "").trim();
    const failed = match[2] === "not ok";

    const members: TestCaseResult[] = [];
    while ((pending.at(-1)?.indent ?? -1) > indent) {
      members.unshift(...(pending.pop()?.tests ?? []));
    }

    const tests: TestCaseResult[] =
      members.length === 0
        ? [
            {
              name,
              status: isSkipped ? "skipped" : failed ? "failed" : "passed",
            },
          ]
        : members.map((entry) => ({
            ...entry,
            name: `${name} > ${entry.name}`,
          }));
    // A group can fail by itself, for example in a hook after its members.
    if (
      members.length > 0 &&
      failed &&
      !isSkipped &&
      !members.some((entry) => entry.status === "failed")
    ) {
      tests.push({ name: `${name} > (group)`, status: "failed" });
    }

    const last = pending.at(-1);
    if (last !== undefined && last.indent === indent) {
      last.tests.push(...tests);
    } else {
      pending.push({ indent, tests });
    }
  }

  // A file that ends well without running a test proves nothing.
  return pending
    .flatMap((entry) => entry.tests)
    .filter(
      (test) => test.status !== "passed" || !TEST_FILE_NAME.test(test.name),
    );
};

const asRecord = (value: unknown): Record<string, unknown> | undefined =>
  typeof value === "object" && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : undefined;

/** Reads the report of `vitest run --reporter=json`. */
export const parseVitestJson = (output: string): TestCaseResult[] => {
  let report: Record<string, unknown> | undefined;
  for (const candidate of [output, ...output.split(/\r?\n/u).reverse()]) {
    try {
      const parsed = asRecord(JSON.parse(candidate) as unknown);
      if (parsed !== undefined && Array.isArray(parsed.testResults)) {
        report = parsed;
        break;
      }
    } catch {
      // Not the report; other output can stand around it.
    }
  }

  const files = Array.isArray(report?.testResults) ? report.testResults : [];
  return files.flatMap((entry): TestCaseResult[] => {
    const file = asRecord(entry);
    const fileName = String(file?.name ?? "unknown file");
    const cases = Array.isArray(file?.assertionResults)
      ? file.assertionResults
      : [];
    const tests = cases.map((item): TestCaseResult => {
      const test = asRecord(item);
      return {
        name: `${fileName} > ${String(test?.fullName ?? test?.title ?? "")}`,
        status:
          test?.status === "passed"
            ? "passed"
            : test?.status === "failed"
              ? "failed"
              : "skipped",
      };
    });
    // A file that does not load reports no tests but is a failure.
    if (
      file?.status === "failed" &&
      !tests.some((test) => test.status === "failed")
    ) {
      tests.push({ name: `${fileName} > (file)`, status: "failed" });
    }
    return tests;
  });
};

export const parseTests = (
  parser: EvidenceParser,
  output: string,
  exitCode: number,
  checkName: string,
): TestCaseResult[] => {
  if (parser === "exit-code") {
    return [{ name: checkName, status: exitCode === 0 ? "passed" : "failed" }];
  }

  const tests = parser === "tap" ? parseTap(output) : parseVitestJson(output);
  // The exit code and the report must agree. If not, trust the failure.
  if (
    exitCode !== 0 &&
    tests.length > 0 &&
    !tests.some((test) => test.status === "failed")
  ) {
    return [
      ...tests,
      { name: `${checkName} > (exit code ${exitCode})`, status: "failed" },
    ];
  }
  return tests;
};

/** Reads lcov text: file path to covered and total line numbers. */
export const parseLcov = (
  text: string,
): Map<string, { covered: number; total: number }> => {
  const hits = new Map<string, Map<number, number>>();
  let current: Map<number, number> | undefined;
  for (const line of text.split(/\r?\n/u)) {
    if (line.startsWith("SF:")) {
      const file = line.slice(3).trim();
      current = hits.get(file) ?? new Map<number, number>();
      hits.set(file, current);
    } else if (line.startsWith("DA:") && current !== undefined) {
      const [lineNumber, count] = line.slice(3).split(",").map(Number);
      if (Number.isInteger(lineNumber) && Number.isFinite(count)) {
        const key = lineNumber as number;
        current.set(key, Math.max(current.get(key) ?? 0, count as number));
      }
    } else if (line === "end_of_record") {
      current = undefined;
    }
  }

  return new Map(
    Array.from(hits, ([file, lines]) => [
      file,
      {
        total: lines.size,
        covered: Array.from(lines.values()).filter((count) => count > 0).length,
      },
    ]),
  );
};
