import { createInterface } from "node:readline/promises";

import type { Command } from "commander";

import {
  FileApprovalStore,
  type ApprovalRecord,
} from "../../workflow/index.js";

const SHOWN_HASH = 12;

/** Asks a person. Without a terminal there is nobody to ask. */
export const askPerson = async (question: string): Promise<string> => {
  if (!process.stdin.isTTY) {
    throw new Error("An approval needs a person at a terminal");
  }
  const reader = createInterface({
    input: process.stdin,
    output: process.stderr,
  });
  try {
    return await reader.question(question);
  } finally {
    reader.close();
  }
};

export const createApprovalCommands = (options: {
  stdout: Pick<NodeJS.WriteStream, "write">;
  ask?: (question: string) => Promise<string>;
}): { register: (program: Command) => void } => {
  const store = new FileApprovalStore();
  const ask = options.ask ?? askPerson;

  const loadPending = (sessionId: string): ApprovalRecord => {
    const record = store.load(sessionId);
    if (record === undefined || record.usedAt !== undefined) {
      throw new Error(`Nothing waits for approval in session ${sessionId}`);
    }
    return record;
  };
  const decide = (
    record: ApprovalRecord,
    outcome: "approved" | "rejected",
  ): void => {
    store.save({ ...record, decision: { outcome, decidedAt: Date.now() } });
    options.stdout.write(
      `${JSON.stringify({ sessionId: record.sessionId, outcome, subject: record.subject }, null, 2)}\n`,
    );
  };

  return {
    register: (program) => {
      program
        .command("agents:approve <sessionId>")
        .description("Show the waiting change and approve it, as a person")
        .action(async (sessionId: string) => {
          const record = loadPending(sessionId);
          const shown = record.subject.slice(0, SHOWN_HASH);
          const answer = await ask(
            [
              record.diff ?? "(no change; the project as it is)",
              `Reasons: ${record.reasons.join(", ")}`,
              `Type ${shown} to approve: `,
            ].join("\n"),
          );
          if (answer.trim() !== shown) {
            throw new Error("Not approved: the text does not match");
          }
          decide(record, "approved");
        });

      program
        .command("agents:reject <sessionId>")
        .description("Reject the waiting change")
        .action((sessionId: string) => {
          decide(loadPending(sessionId), "rejected");
        });
    },
  };
};
