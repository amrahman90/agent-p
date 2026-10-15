import { createHash } from "node:crypto";
import { lstatSync, readdirSync, readFileSync, readlinkSync } from "node:fs";
import { join, relative, sep } from "node:path";

/** Folders that tools write to, so a test run alone never changes the hash. */
export const DEFAULT_TREE_EXCLUDES: readonly string[] = [
  ".git",
  ".agent-p",
  "node_modules",
  "dist",
  "coverage",
];

/** Hash of every project file's path and content, in a fixed order. */
export const hashProjectTree = (
  root: string,
  excludes: readonly string[] = DEFAULT_TREE_EXCLUDES,
): string => {
  const excluded = new Set(excludes);
  const hash = createHash("sha256");

  const visit = (folder: string): void => {
    const names = readdirSync(folder).sort();
    for (const name of names) {
      const path = join(folder, name);
      const shown = relative(root, path).split(sep).join("/");
      if (excluded.has(name) || excluded.has(shown)) {
        continue;
      }
      const info = lstatSync(path);
      if (info.isDirectory()) {
        visit(path);
      } else if (info.isSymbolicLink()) {
        hash.update(JSON.stringify([shown, "link", readlinkSync(path)]));
      } else if (info.isFile()) {
        const content = createHash("sha256")
          .update(readFileSync(path))
          .digest("hex");
        hash.update(JSON.stringify([shown, "file", content]));
      }
    }
  };

  visit(root);
  return hash.digest("hex");
};
