import { z } from "zod";

const pathSchema = z.string().trim().min(1).max(260);

/** One change to one file. Paths are relative to the project folder. */
export const editSchema = z.union([
  z
    .object({
      path: pathSchema,
      /** Must occur exactly once in the file. */
      find: z.string().min(1),
      replace: z.string(),
    })
    .strict(),
  z.object({ path: pathSchema, create: z.string() }).strict(),
  z.object({ path: pathSchema, delete: z.literal(true) }).strict(),
]);
export type Edit = z.infer<typeof editSchema>;

export const proposedChangeSchema = z
  .object({
    /** Tests for the change. They are added first and should fail then. */
    tests: z.array(editSchema).default([]),
    edits: z.array(editSchema).default([]),
  })
  .strict()
  .refine((change) => change.tests.length + change.edits.length > 0, {
    message: "the change is empty",
  });
export type ProposedChange = z.infer<typeof proposedChangeSchema>;

export interface EditorRequest {
  readonly query: string;
  /** Files that the task names, as they are now. */
  readonly files: readonly { readonly path: string; readonly text: string }[];
}

/** Proposes a change. It never touches a file itself. */
export interface CodeEditor {
  /** patch: prepared beforehand. model: written by a language model. */
  readonly kind: "patch" | "model";
  propose(request: EditorRequest): Promise<ProposedChange>;
}
