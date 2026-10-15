import { readFileSync } from "node:fs";

import {
  proposedChangeSchema,
  type CodeEditor,
  type ProposedChange,
} from "./types.js";

/** Uses a prepared change from a JSON file. No model, always the same. */
export class PatchEditor implements CodeEditor {
  readonly kind = "patch";

  constructor(private readonly file: string) {}

  async propose(): Promise<ProposedChange> {
    return proposedChangeSchema.parse(
      JSON.parse(readFileSync(this.file, "utf8")),
    );
  }
}
