import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative, sep } from "node:path";

import type { SanitizedSearchRequest, SearchHit } from "./types.js";

const SKIPPED_FOLDERS: ReadonlySet<string> = new Set([".git", "node_modules"]);
const MAX_FILE_BYTES = 1024 * 1024;

/**
 * Plain-text search for computers without ripgrep. It is slower, and unlike
 * ripgrep it does not read .gitignore. It takes no regular expressions: in
 * JavaScript, one from a caller could run for ever.
 */
export const scanFiles = (request: SanitizedSearchRequest): SearchHit[] => {
  const fold = (text: string): string =>
    request.caseSensitive ? text : text.toLowerCase();
  const needle = fold(request.query);
  const hits: SearchHit[] = [];

  const visit = (folder: string): void => {
    for (const entry of readdirSync(folder, { withFileTypes: true }).sort(
      (left, right) => (left.name < right.name ? -1 : 1),
    )) {
      if (hits.length >= request.limit) {
        return;
      }
      if (entry.name.startsWith(".") && !request.includeHidden) {
        continue;
      }
      const path = join(folder, entry.name);
      if (entry.isDirectory()) {
        if (!SKIPPED_FOLDERS.has(entry.name)) {
          visit(path);
        }
        continue;
      }
      if (!entry.isFile() || statSync(path).size > MAX_FILE_BYTES) {
        continue;
      }
      const text = readFileSync(path, "utf8");
      if (text.includes("\0")) {
        continue;
      }
      for (const [index, line] of text.split(/\r?\n/u).entries()) {
        const column = fold(line).indexOf(needle);
        if (column >= 0 && hits.length < request.limit) {
          hits.push({
            // Written as ripgrep writes it.
            filePath: `./${relative(request.resolvedRoot, path).split(sep).join("/")}`,
            line: index + 1,
            column: column + 1,
            preview: line,
            score: 0,
          });
        }
      }
    }
  };

  visit(request.resolvedRoot);
  return hits;
};
