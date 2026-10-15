const MAX_TITLE_LENGTH = 120;

/** The first line of a task, for a summary. The task itself can be long. */
export const taskTitle = (query: string): string => {
  const line = query.trim().split(/\r?\n/u)[0] ?? "";
  return line.length > MAX_TITLE_LENGTH
    ? `${line.slice(0, MAX_TITLE_LENGTH)}...`
    : line;
};
