import { Command } from "commander";

import { loadConfig } from "../config/load-config.js";
import { connectMemoryLayers } from "../core/memory-layers.js";
import { bootstrapContainer } from "../core/bootstrap.js";
import type { Container, Token } from "../core/container.js";
import { TOKENS } from "../core/container.js";
import {
  ProgressReportPipeline,
  SkillEffectivenessStore,
} from "../evals/index.js";
import { SessionMetricsTracker } from "../telemetry/index.js";
import { CostTrackingMiddleware } from "../telemetry/index.js";

import { createConfigCommands } from "./commands/config.js";
import { createStatsCommands } from "./commands/stats.js";
import { createDebugCommands } from "./commands/debug.js";
import { createHookCommands } from "./commands/hooks.js";
import { createSkillsCommands } from "./commands/skills.js";
import { createAgentCommands } from "./commands/agents.js";
import { createApprovalCommands } from "./commands/approvals.js";

export interface CliDependencies {
  readonly container?: Container;
  readonly stdout?: Pick<NodeJS.WriteStream, "write">;
  /** Asks a person at the terminal; replaced in tests. */
  readonly ask?: (question: string) => Promise<string>;
}

export const createCliProgram = (
  dependencies: CliDependencies = {},
): Command => {
  const container = dependencies.container ?? bootstrapContainer();
  const stdout = dependencies.stdout ?? process.stdout;

  const telemetryTracker = container.resolveOptional(
    TOKENS.SessionMetricsTracker as Token<SessionMetricsTracker>,
  );
  const tokenCostTracker = container.resolveOptional(
    TOKENS.CostTrackingMiddleware as Token<CostTrackingMiddleware>,
  );
  const skillEffectiveness = container.resolveOptional(
    TOKENS.SkillEffectivenessStore as Token<SkillEffectivenessStore>,
  );
  const progressReports = container.resolveOptional(
    TOKENS.ProgressReportPipeline as Token<ProgressReportPipeline>,
  );

  const program = new Command();

  program
    .name("agent-p")
    .description("Agentic workflow tool for software engineering tasks")
    .version("0.1.0");

  const configCommands = createConfigCommands({ stdout });
  configCommands.register(program);

  const statsCommands = createStatsCommands({ container, stdout });
  statsCommands.register(program);

  const debugCommands = createDebugCommands({
    container,
    stdout,
    ...(telemetryTracker !== undefined ? { telemetryTracker } : {}),
    ...(progressReports !== undefined ? { progressReports } : {}),
    ...(skillEffectiveness !== undefined ? { skillEffectiveness } : {}),
    ...(tokenCostTracker !== undefined ? { tokenCostTracker } : {}),
  });
  debugCommands.register(program);

  const hookCommands = createHookCommands({ container, stdout });
  hookCommands.register(program);

  const skillsCommands = createSkillsCommands({
    container,
    stdout,
    ...(skillEffectiveness !== undefined ? { skillEffectiveness } : {}),
  });
  skillsCommands.register(program);

  const agentCommands = createAgentCommands({
    container,
    stdout,
    ...(telemetryTracker !== undefined ? { telemetryTracker } : {}),
    ...(progressReports !== undefined ? { progressReports } : {}),
  });
  agentCommands.register(program);

  createApprovalCommands({
    stdout,
    ...(dependencies.ask !== undefined ? { ask: dependencies.ask } : {}),
  }).register(program);

  return program;
};

export const runCli = async (
  argv: readonly string[] = process.argv,
): Promise<void> => {
  const container = bootstrapContainer();
  const program = createCliProgram({ container, stdout: process.stdout });
  program.hook("preAction", async (_program, action) => {
    const usesMemory =
      action.name().startsWith("agents:") ||
      (action.name() === "memory" && action.parent?.name() === "debug");
    if (usesMemory) {
      await connectMemoryLayers(container, loadConfig().memory);
    }
  });
  await program.parseAsync(argv as string[]);
};
