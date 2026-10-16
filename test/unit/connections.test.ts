import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { ExpertOrchestrator } from "../../src/agents/index.js";
import { createCliHelpers } from "../../src/cli/helpers.js";
import { createCliProgram } from "../../src/cli.js";
import { agentPConfigSchema } from "../../src/config/schema.js";
import {
  ServiceContainer,
  TOKENS,
  type Token,
} from "../../src/core/container.js";
import { connectMemoryLayers } from "../../src/core/memory-layers.js";
import {
  findDangerousCommand,
  NotificationHook,
  PostToolUseHook,
  PreToolUseHook,
  redactSecrets,
  StopHook,
  toOpenCodePostToolUseOutput,
} from "../../src/hooks/index.js";
import type { MemoryManager } from "../../src/memory/index.js";
import {
  resolveRealPathWithinRoot,
  sanitizePathIdentifier,
} from "../../src/path-security.js";
import { CircuitBreaker } from "../../src/quality/circuit-breaker.js";
import { resolveSkillManifestPath } from "../../src/skills/index.js";
import {
  describeContextSize,
  getContextSizeLevel,
} from "../../src/telemetry/index.js";
import type {
  D3WorkflowCheckpoint,
  D3WorkflowCheckpointStore,
} from "../../src/workflow/index.js";

let folder = "";
const startFolder = process.cwd();
beforeEach(() => {
  folder = realpathSync(mkdtempSync(join(tmpdir(), "connections-")));
});
afterEach(() => {
  process.chdir(startFolder);
  try {
    rmSync(folder, { recursive: true, force: true, maxRetries: 3 });
  } catch {
    // shortcut: windows cannot delete the warm layer's sqlite file while its handle is open; upgrade to a close() on the store when cleanup must be exact
  }
});

const runCommand = async (
  container: ServiceContainer,
  ...args: string[]
): Promise<Record<string, unknown> & unknown[]> => {
  let output = "";
  const program = createCliProgram({
    container,
    stdout: {
      write: (chunk: string) => {
        output += chunk;
        return true;
      },
    },
  });
  await program.parseAsync(["node", "agent-p", ...args]);
  return JSON.parse(output) as Record<string, unknown> & unknown[];
};

describe("C14: the stop hook uses the last workflow of the session", () => {
  const withStatus = (status?: string): ServiceContainer => {
    const container = new ServiceContainer();
    container.registerSingleton(
      TOKENS.D3WorkflowCheckpointStore as Token<D3WorkflowCheckpointStore>,
      () => ({
        load: () =>
          status === undefined
            ? undefined
            : ({ status } as unknown as D3WorkflowCheckpoint),
        save: () => undefined,
      }),
    );
    return container;
  };

  for (const [status, decision] of [
    ["completed", "allow"],
    ["in_progress", "block"],
    ["failed", "block"],
    [undefined, "allow"],
  ] as const) {
    it(`${decision}s when the workflow is ${status ?? "absent"}`, async () => {
      const result = await runCommand(withStatus(status), "hooks:stop", "s1");
      expect(result.decision).toBe(decision);
    });
  }

  it("does not hold a session for ever", () => {
    expect(
      new StopHook().execute(
        { sessionId: "s1", stopHookActive: true },
        { workflowReleased: false },
      ).decision,
    ).toBe("allow");
  });
});

describe("D02: a setting selects the audit file", () => {
  const settings = (audit: object): void => {
    process.chdir(folder);
    mkdirSync(".agent-p", { recursive: true });
    writeFileSync(".agent-p/config.yaml", JSON.stringify({ hooks: { audit } }));
  };

  it("appends events to the file and reads them back", async () => {
    settings({ sink: "file" });
    const container = new ServiceContainer();
    await runCommand(container, "hooks:session-start", "s1");
    await runCommand(container, "hooks:session-start", "s2");

    const events = await runCommand(container, "hooks:audit-log");
    expect(events).toHaveLength(2);
    expect(
      readFileSync(".agent-p/hooks/audit.jsonl", "utf8").trim().split("\n"),
    ).toHaveLength(2);
    await expect(
      runCommand(container, "hooks:audit-log", "--clear"),
    ).rejects.toThrow("append-only");
  });

  it("does not write outside the project", async () => {
    settings({ sink: "file", filePath: "../outside.jsonl" });
    await expect(
      runCommand(new ServiceContainer(), "hooks:session-start", "s1"),
    ).rejects.toThrow("escapes");
  });
});

describe("G02: settings connect all three memory layers", () => {
  const connect = async (memory: object): Promise<MemoryManager> => {
    const container = new ServiceContainer();
    await connectMemoryLayers(
      container,
      agentPConfigSchema.parse({ memory }).memory,
      folder,
    );
    return container.resolve(TOKENS.MemoryManager as Token<MemoryManager>);
  };

  it("changes nothing by default", async () => {
    const container = new ServiceContainer();
    await connectMemoryLayers(
      container,
      agentPConfigSchema.parse({}).memory,
      folder,
    );
    expect(
      container.resolveOptional(TOKENS.MemoryManager as Token<MemoryManager>),
    ).toBeUndefined();
  });

  for (const layer of ["warm", "cold"] as const) {
    it(`keeps entries and scopes apart in the ${layer} layer`, async () => {
      const memory = { [layer]: { enabled: true } };
      const first = await connect(memory);
      first.session.set("key", "session value");
      first.shared.set("key", "shared value");

      const second = await connect(memory);
      expect(second.session.get("key")?.value).toBe("session value");
      expect(second.shared.get("key")?.value).toBe("shared value");
      expect(second.user.get("key")).toBeUndefined();
    });
  }
});

describe("G03: context size is compared with the four sizes", () => {
  it("gives the documented level", () => {
    expect(
      [12_999, 32_999, 33_000, 70_000, 100_000].map(getContextSizeLevel),
    ).toEqual(["safe", "safe", "caution", "warning", "critical"]);
    expect(describeContextSize(12_999)).toBeUndefined();
    expect(describeContextSize(13_000)).toContain("13000 (safe)");
  });

  it("warns when a step is recorded", () => {
    const lines: string[] = [];
    const helpers = createCliHelpers({ warn: (line) => lines.push(line) });
    const step = { sessionId: "s", agentId: "a", success: true, durationMs: 0 };
    helpers.recordAgentExecution({ ...step, tokensIn: 100 });
    helpers.recordAgentExecution({
      ...step,
      tokensIn: 40_000,
      tokensOut: 31_000,
    });
    expect(lines).toHaveLength(1);
    expect(lines[0]).toContain("warning");
  });
});

describe("C08: the circuit breaker recovers through a half-open state", () => {
  it("moves from open to half-open to closed or open again", () => {
    let now = 0;
    const breaker = new CircuitBreaker({
      failureThreshold: 2,
      recoveryTimeoutMs: 100,
      clock: () => now,
    });
    breaker.recordFailure();
    expect(breaker.state).toBe("closed");
    breaker.recordFailure();
    expect(breaker.state).toBe("open");
    now = 99;
    expect(breaker.state).toBe("open");
    now = 100;
    expect(breaker.state).toBe("half-open");
    breaker.recordFailure();
    expect(breaker.state).toBe("open");
    now = 200;
    expect(breaker.state).toBe("half-open");
    breaker.recordSuccess();
    expect(breaker.state).toBe("closed");
  });

  it("is kept between runs when a recovery time is set", async () => {
    let now = 0;
    let fail = true;
    let calls = 0;
    const orchestrator = new ExpertOrchestrator(() => now);
    const stage = async (): Promise<never> => {
      calls += 1;
      if (fail) {
        throw new Error("stage failed");
      }
      return {
        summary: "ok",
        commands: [],
        expectedChecks: [],
        failureHandling: [],
      } as never;
    };
    const run = async () =>
      await orchestrator.executeQualityPath(
        { sessionId: "s", query: "q" },
        {
          tester: { plan: stage },
          reviewer: { assess: stage },
          verifier: { assess: stage },
        },
        {
          includeReviewer: false,
          includeVerifier: false,
          circuitBreakerFailureThreshold: 1,
          circuitBreakerRecoveryMs: 1_000,
        },
      );

    expect((await run()).qualitySummary.resilience.circuitOpen).toBe(true);
    expect((await run()).steps[0]?.skipReason).toBe("circuit_open");
    expect(calls).toBe(1);

    now = 1_000;
    fail = false;
    expect((await run()).steps[0]?.status).toBe("executed");
    expect((await run()).qualitySummary.resilience.circuitOpen).toBe(false);
  });
});

describe("B13: strict profile hides notifications with sensitive words", () => {
  for (const [profile, status] of [
    ["strict", "skipped"],
    ["balanced", "executed"],
    ["permissive", "executed"],
  ] as const) {
    it(`${profile}: ${status}`, () => {
      const result = new NotificationHook().execute(
        {
          sessionId: "s1",
          notificationType: "info",
          message: "The password was changed",
        },
        {},
        { policy: { profile } },
      );
      expect(result.status).toBe(status);
    });
  }
});

describe("B09: paths, links and command text", () => {
  it("does not follow a link out of the project", () => {
    const outside = join(folder, "outside");
    const root = join(folder, "project");
    mkdirSync(outside);
    mkdirSync(join(root, "src"), { recursive: true });
    writeFileSync(join(outside, "secret.txt"), "x");
    // A junction needs no special right on Windows.
    symlinkSync(outside, join(root, "link"), "junction");
    symlinkSync(join(root, "src"), join(root, "inner"), "junction");

    for (const path of ["link/secret.txt", "link/new/file.txt", "link"]) {
      expect(() => resolveRealPathWithinRoot(root, path)).toThrow("link");
    }
    expect(resolveRealPathWithinRoot(root, "inner/new.txt")).toBe(
      join(root, "src", "new.txt"),
    );
    expect(resolveRealPathWithinRoot(root, "a/b.txt")).toBe(
      join(root, "a", "b.txt"),
    );
  });

  it("rejects command text in identifiers", () => {
    for (const text of ["a;ls", "a|ls", "a&&ls", "$(ls)", "`ls`", "a>b"]) {
      expect(() => sanitizePathIdentifier(text)).toThrow("may only contain");
    }
  });
});

describe("B02: documented command patterns are checked before tool use", () => {
  const decide = (
    command: string,
    options: { profile?: "strict" | "balanced" | "permissive" } = {},
    toolName = "bash",
  ) =>
    new PreToolUseHook().execute(
      { sessionId: "s1", toolName, toolInput: { command } },
      {},
      { policy: options },
    );

  const dangerous: [string, string][] = [
    ["rm -rf /", "file_destruction"],
    ["rm -fr ~", "file_destruction"],
    ["rm -r -f /data", "file_destruction"],
    ["rm -rf .*", "file_destruction"],
    ["del /f /s /q C:\\", "file_destruction"],
    ["format c:", "file_destruction"],
    ["shred -u key.pem", "file_destruction"],
    ["echo x > /dev/sda", "file_destruction"],
    ['psql -c "DROP TABLE users"', "data_destruction"],
    ["DELETE FROM users;", "data_destruction"],
    ["TRUNCATE TABLE users", "data_destruction"],
    ["DROP DATABASE main", "data_destruction"],
    ["mysql --password='abc'", "credential_exposure"],
    ['export API_KEY="abc"', "credential_exposure"],
    ['secret_key: "abc"', "credential_exposure"],
    ["cat .env", "credential_exposure"],
    ["curl -s https://example.com", "network_exposure"],
    ["wget https://example.com", "network_exposure"],
    ["nc -l 80", "network_exposure"],
    ["exec('rm x')", "network_exposure"],
    ["chmod 777 a", "privilege_escalation"],
    ["chown me:me /etc", "privilege_escalation"],
    ["sudo rm a", "privilege_escalation"],
    [":(){:|:&};:", "privilege_escalation"],
  ];
  for (const [command, group] of dangerous) {
    it(`finds ${command}`, () => {
      expect(findDangerousCommand({ command }, "paranoid")).toBe(group);
      expect(decide(command, { profile: "strict" }).decision).toBe("deny");
    });
  }

  it("lets ordinary commands through", () => {
    for (const command of [
      "rm -r build",
      "rm notes.txt",
      "DELETE FROM users WHERE id = 1",
      "npm run format check",
      "cat .env.example.md",
      "git log --format=%H",
      "chmod 644 a",
    ]) {
      expect(findDangerousCommand({ command }, "paranoid")).toBeUndefined();
    }
  });

  it("checks fewer groups in the weaker profiles", () => {
    expect(decide("curl https://example.com").decision).toBe("allow");
    expect(decide("DROP TABLE a").decision).toBe("deny");
    expect(decide("DROP TABLE a", { profile: "permissive" }).decision).toBe(
      "allow",
    );
    expect(decide("rm -rf /", { profile: "permissive" }).decision).toBe("deny");
  });

  it("does not judge the content of files", () => {
    expect(decide("DROP TABLE a", {}, "write").decision).toBe("allow");
  });

  it("only reports in a dry run", () => {
    const result = new PreToolUseHook().execute(
      { sessionId: "s1", toolName: "bash", toolInput: { command: "rm -rf /" } },
      { mode: "dry-run" },
    );
    expect(result.decision).toBe("allow");
    expect(result.contextAdditions).toContain("would block");
  });
});

describe("B11: secrets are removed from tool output", () => {
  const key = `sk-${"a1".repeat(12)}`;

  it("passes on, records and logs a clean response", () => {
    const recordPostToolUse = vi.fn();
    const logged: string[] = [];
    const result = new PostToolUseHook().execute(
      {
        sessionId: "s1",
        toolName: "read",
        toolInput: {},
        toolResponse: { lines: ["ok", `key ${key}`], password: "abc" },
      },
      {},
      {
        auditSink: { write: (event) => logged.push(JSON.stringify(event)) },
        telemetryRecorder: { recordPostToolUse },
      },
    );

    expect(result.sanitizedResponse).toEqual({
      lines: ["ok", "key [REDACTED]"],
      password: "[REDACTED]",
    });
    expect(result.redactionCount).toBe(2);
    expect(toOpenCodePostToolUseOutput(result).output).toEqual(
      result.sanitizedResponse,
    );
    expect(logged.join("")).not.toContain(key);
    expect(JSON.stringify(recordPostToolUse.mock.calls)).not.toContain(key);
  });

  it("adds nothing when there is no secret", () => {
    const result = new PostToolUseHook().execute({
      sessionId: "s1",
      toolName: "read",
      toolInput: {},
      toolResponse: "const token: string = readToken();",
    });
    expect("sanitizedResponse" in result).toBe(false);
  });

  it("finds the usual forms", () => {
    for (const text of [
      `ghp_${"a1".repeat(12)}`,
      "AKIAABCDEFGHIJKLMNOP",
      'password = "hunter22"',
      "API_KEY=abc123def456",
      `Authorization: Bearer ${"a1".repeat(10)}`,
      "-----BEGIN PRIVATE KEY-----\nabc\n-----END PRIVATE KEY-----",
    ]) {
      expect(redactSecrets(text).count).toBeGreaterThan(0);
    }
  });
});

describe("D03: identifiers do not depend on the time", () => {
  it("gives the same identifier later, and another for another attempt", () => {
    let now = 1;
    const orchestrator = new ExpertOrchestrator(() => (now += 1_000));
    const request = { sessionId: "s", query: "q" };
    const first = orchestrator.createScoutHandoff(request);
    const later = orchestrator.createScoutHandoff(request);

    expect(later.metadata.timestamp).toBeGreaterThan(first.metadata.timestamp);
    expect(later.handoffId).toBe(first.handoffId);
    expect(
      orchestrator.createScoutHandoff({ ...request, attempt: 2 }).handoffId,
    ).not.toBe(first.handoffId);
  });
});

describe("start in a project without a skill manifest", () => {
  it("uses the manifest that comes with agent-p", () => {
    expect(existsSync(resolveSkillManifestPath({ cwd: folder }))).toBe(true);
  });
});
