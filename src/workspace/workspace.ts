import { createHash, randomUUID } from "node:crypto";
import {
  chmodSync,
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  renameSync,
  rmSync,
  statSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { basename, dirname, join, relative, resolve, sep } from "node:path";

import type { CodeEditor, Edit, ProposedChange } from "../editor/index.js";
import { hashProjectTree } from "../evidence/index.js";
import { resolveRealPathWithinRoot } from "../path-security.js";
import { unifiedDiff } from "./diff.js";

/** Not copied. Nothing in here is part of a change. */
const NOT_COPIED: ReadonlySet<string> = new Set([
  ".git",
  ".agent-p",
  "node_modules",
  "coverage",
]);
const PROTECTED =
  /(?:^|\/)(?:\.git|\.agent-p|node_modules|\.env[^/]*)(?:\/|$)/iu;

export interface WorkspaceOptions {
  /** The original project. Written to only by deliver(). */
  readonly root: string;
  readonly editor: CodeEditor;
  readonly maxFiles?: number;
  readonly maxChangeBytes?: number;
  readonly treeExcludes?: readonly string[];
}

export interface ChangeRecord {
  readonly source: CodeEditor["kind"];
  readonly files: readonly string[];
  readonly diff: string;
  readonly diffSha256: string;
  /** Whether the change is in the original project. */
  readonly delivered: boolean;
}

interface FileState {
  readonly before: string | null;
  after: string | null;
}

const DEFAULT_MAX_FILES = 20;
const DEFAULT_MAX_CHANGE_BYTES = 200_000;
const MAX_CONTEXT_FILE_BYTES = 100_000;

const readText = (path: string): string => {
  const bytes = readFileSync(path);
  const text = bytes.toString("utf8");
  if (!Buffer.from(text, "utf8").equals(bytes)) {
    throw new Error(`Not a UTF-8 text file: ${basename(path)}`);
  }
  return text;
};

/**
 * A copy of the project in a temporary folder. A change is made and tested
 * there. The original stays as it is until deliver() is called.
 */
export class Workspace {
  readonly root: string;

  private readonly original: string;

  private readonly originalTree: string;

  private readonly changes = new Map<string, FileState>();

  private proposal: Promise<ProposedChange> | undefined;

  private proposed: ProposedChange | undefined;

  private testsApplied = false;

  private editsApplied = false;

  private delivered = false;

  constructor(private readonly options: WorkspaceOptions) {
    this.original = realpathSync(resolve(options.root));
    this.originalTree = this.hash(this.original);
    this.root = realpathSync(mkdtempSync(join(tmpdir(), "agent-workspace-")));
    cpSync(this.original, this.root, {
      recursive: true,
      verbatimSymlinks: true,
      filter: (source) =>
        !relative(this.original, source)
          .split(sep)
          .some((part) => NOT_COPIED.has(part)),
    });
    const modules = join(this.original, "node_modules");
    if (existsSync(modules)) {
      // Linked, not copied. A junction needs no special right on Windows.
      symlinkSync(modules, join(this.root, "node_modules"), "junction");
    }
    // Tools may expect the folder for their coverage report.
    mkdirSync(join(this.root, "coverage"), { recursive: true });
  }

  /** Adds the tests of the change, before the change itself. */
  async applyTests(query: string, files: readonly string[]): Promise<void> {
    const change = await this.propose(query, files);
    if (!this.testsApplied) {
      this.apply(change.tests);
      this.testsApplied = true;
    }
  }

  async applyEdits(
    query: string,
    files: readonly string[],
  ): Promise<ChangeRecord> {
    await this.applyTests(query, files);
    const change = await this.propose(query, files);
    if (!this.editsApplied) {
      this.apply(change.edits);
      this.editsApplied = true;
    }
    return this.record();
  }

  /** The change as the editor gave it, to repeat it after an approval. */
  proposedChange(): ProposedChange | undefined {
    return this.proposed;
  }

  record(): ChangeRecord {
    const changed = Array.from(this.changes)
      .filter(([, state]) => state.before !== state.after)
      .sort(([left], [right]) => (left < right ? -1 : 1));
    const diff = changed
      .map(([path, state]) => unifiedDiff(path, state.before, state.after))
      .join("");
    return {
      source: this.options.editor.kind,
      files: changed.map(([path]) => path),
      diff,
      diffSha256: createHash("sha256").update(diff).digest("hex"),
      delivered: this.delivered,
    };
  }

  /** Writes the change into the original project: all files or none. */
  deliver(): ChangeRecord {
    if (this.delivered) {
      return this.record();
    }
    if (this.hash(this.original) !== this.originalTree) {
      throw new Error("The original project changed during the workflow");
    }
    const changed = Array.from(this.changes).filter(
      ([, state]) => state.before !== state.after,
    );
    for (const [path, state] of changed) {
      const tested = resolveRealPathWithinRoot(this.root, path);
      if ((existsSync(tested) ? readText(tested) : null) !== state.after) {
        throw new Error(`The tested file is not the proposed one: ${path}`);
      }
    }

    const written: [string, FileState][] = [];
    try {
      for (const [path, state] of changed) {
        written.push([path, state]);
        this.write(this.original, path, state.after);
      }
    } catch (error: unknown) {
      for (const [path, state] of written) {
        this.write(this.original, path, state.before);
      }
      throw error;
    }
    this.delivered = true;
    return this.record();
  }

  dispose(): void {
    rmSync(this.root, { recursive: true, force: true, maxRetries: 3 });
  }

  private hash(root: string): string {
    return hashProjectTree(root, [
      ".git",
      ".agent-p",
      "node_modules",
      "dist",
      "coverage",
      ...(this.options.treeExcludes ?? []),
    ]);
  }

  /** The editor is asked once; every phase works on the same proposal. */
  private async propose(
    query: string,
    files: readonly string[],
  ): Promise<ProposedChange> {
    this.proposal ??= this.options.editor.propose({
      query,
      files: files.flatMap((path) => {
        const shown = path.replace(/\\/gu, "/").replace(/^\.\//u, "");
        if (PROTECTED.test(shown)) {
          return [];
        }
        const full = resolveRealPathWithinRoot(this.root, shown);
        return existsSync(full) &&
          statSync(full).isFile() &&
          statSync(full).size <= MAX_CONTEXT_FILE_BYTES
          ? [{ path: shown, text: readText(full) }]
          : [];
      }),
    });
    this.proposed = await this.proposal;
    return this.proposed;
  }

  private apply(edits: readonly Edit[]): void {
    // Everything is checked on a copy first, so a bad edit changes nothing.
    const next = new Map(
      Array.from(this.changes, ([path, state]) => [path, { ...state }]),
    );
    for (const edit of edits) {
      const path = this.checkPath(edit.path);
      const full = resolveRealPathWithinRoot(this.root, path);
      const state: FileState =
        next.get(path) ??
        ((): FileState => {
          const text = existsSync(full) ? readText(full) : null;
          return { before: text, after: text };
        })();
      next.set(path, state);

      if ("create" in edit) {
        if (state.after !== null) {
          throw new Error(`The file exists already: ${path}`);
        }
        state.after = edit.create;
      } else if (state.after === null) {
        throw new Error(`The file does not exist: ${path}`);
      } else if ("delete" in edit) {
        state.after = null;
      } else {
        state.after = this.replaceOnce(path, state.after, edit);
      }
    }

    const changed = Array.from(next.values()).filter(
      (state) => state.before !== state.after,
    );
    if (changed.length > (this.options.maxFiles ?? DEFAULT_MAX_FILES)) {
      throw new Error(`The change has too many files: ${changed.length}`);
    }
    const bytes = Array.from(next)
      .filter(([, state]) => state.before !== state.after)
      .reduce(
        (sum, [path, state]) =>
          sum + Buffer.byteLength(unifiedDiff(path, state.before, state.after)),
        0,
      );
    if (bytes > (this.options.maxChangeBytes ?? DEFAULT_MAX_CHANGE_BYTES)) {
      throw new Error(`The change is too large: ${bytes} bytes`);
    }

    for (const [path, state] of next) {
      if (state.after !== this.changes.get(path)?.after) {
        this.write(this.root, path, state.after);
      }
      this.changes.set(path, state);
    }
  }

  private checkPath(path: string): string {
    const full = resolveRealPathWithinRoot(this.root, path);
    const shown = relative(this.root, full).split(sep).join("/");
    if (shown.length === 0 || PROTECTED.test(shown)) {
      throw new Error(`The change may not touch this path: ${path}`);
    }
    return shown;
  }

  private replaceOnce(
    path: string,
    text: string,
    edit: { readonly find: string; readonly replace: string },
  ): string {
    // An editor usually writes \n, also for a file with Windows line ends.
    const windows = text.includes("\r\n") && !edit.find.includes("\r\n");
    const adapt = (value: string): string =>
      windows ? value.replace(/\r?\n/gu, "\r\n") : value;
    const parts = text.split(adapt(edit.find));
    if (parts.length !== 2) {
      throw new Error(
        `The text to replace occurs ${parts.length - 1} times in ${path}, not once`,
      );
    }
    return parts.join(adapt(edit.replace));
  }

  /** Writes beside the file first, so that no half-written file remains. */
  private write(root: string, path: string, text: string | null): void {
    const full = resolveRealPathWithinRoot(root, path);
    if (text === null) {
      rmSync(full, { force: true });
      return;
    }
    mkdirSync(dirname(full), { recursive: true });
    const temporary = `${full}.${randomUUID()}.tmp`;
    try {
      writeFileSync(temporary, text, "utf8");
      if (existsSync(full)) {
        chmodSync(temporary, statSync(full).mode);
      }
      renameSync(temporary, full);
    } finally {
      rmSync(temporary, { force: true });
    }
  }
}
