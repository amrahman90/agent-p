const CONTEXT_LINES = 3;

const toLines = (text: string | null): string[] => {
  if (text === null || text.length === 0) {
    return [];
  }
  const lines = text.split("\n");
  return lines.at(-1) === ""
    ? lines.slice(0, -1).map((line) => `${line}\n`)
    : lines.map((line, index) =>
        index === lines.length - 1 ? line : `${line}\n`,
      );
};

const show = (mark: string, line: string): string =>
  line.endsWith("\n")
    ? `${mark}${line}`
    : `${mark}${line}\n\\ No newline at end of file\n`;

/**
 * A unified diff of one file, with one block from the first to the last
 * changed line. null stands for a file that does not exist.
 */
export const unifiedDiff = (
  path: string,
  before: string | null,
  after: string | null,
): string => {
  const old = toLines(before);
  const next = toLines(after);
  let start = 0;
  while (
    start < old.length &&
    start < next.length &&
    old[start] === next[start]
  ) {
    start += 1;
  }
  let end = 0;
  while (
    end < old.length - start &&
    end < next.length - start &&
    old[old.length - 1 - end] === next[next.length - 1 - end]
  ) {
    end += 1;
  }

  const from = Math.max(0, start - CONTEXT_LINES);
  const oldTo = Math.min(old.length, old.length - end + CONTEXT_LINES);
  const nextTo = Math.min(next.length, next.length - end + CONTEXT_LINES);
  const range = (count: number): string =>
    `${count === 0 ? from : from + 1},${count}`;
  return [
    `--- ${before === null ? "/dev/null" : `a/${path}`}\n`,
    `+++ ${after === null ? "/dev/null" : `b/${path}`}\n`,
    `@@ -${range(oldTo - from)} +${range(nextTo - from)} @@\n`,
    ...old.slice(from, start).map((line) => show(" ", line)),
    ...old.slice(start, old.length - end).map((line) => show("-", line)),
    ...next.slice(start, next.length - end).map((line) => show("+", line)),
    ...old.slice(old.length - end, oldTo).map((line) => show(" ", line)),
  ].join("");
};
