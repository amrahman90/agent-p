import { join } from "node:path";

import type { AgentPConfig } from "../config/schema.js";
import { MemoryManager, WarmMemoryStore } from "../memory/index.js";
import { resolvePathWithinRoot } from "../path-security.js";
import { TOKENS, type Container, type Token } from "./container.js";

const WARM_SEARCH_LIMIT = 100;

/**
 * Connects the second and third memory layer if the settings ask for them.
 * Call it before the first use of the memory manager.
 */
export const connectMemoryLayers = async (
  container: Container,
  settings: AgentPConfig["memory"],
  workspaceRoot: string = process.cwd(),
): Promise<void> => {
  if (!settings.warm.enabled && !settings.cold.enabled) {
    return;
  }

  const warm = settings.warm.enabled
    ? await WarmMemoryStore.create({
        dbPath: resolvePathWithinRoot(workspaceRoot, settings.warm.dbPath),
        maxSearchResults: WARM_SEARCH_LIMIT,
      })
    : undefined;
  const manager = new MemoryManager({
    hot: settings.hot,
    ...(warm !== undefined ? { warm: { store: warm } } : {}),
    ...(settings.cold.enabled
      ? {
          cold: {
            archivePath: join(
              resolvePathWithinRoot(workspaceRoot, settings.cold.archivePath),
              "memory.jsonl",
            ),
          },
          // The archive is only written to with this value.
          policy: { retainHotMs: 0 },
        }
      : {}),
  });
  container.registerSingleton(
    TOKENS.MemoryManager as Token<MemoryManager>,
    () => manager,
  );
};
