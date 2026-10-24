# agent-p

[![License: Apache-2.0](https://img.shields.io/badge/license-Apache--2.0-blue.svg)](LICENSE)
![Node](https://img.shields.io/badge/node-%3E%3D24-green)
![pnpm](https://img.shields.io/badge/pnpm-10.30.3-orange)
![Version](https://img.shields.io/badge/version-0.1.0-blue)

**Multi-Agent Orchestration & Context Engineering toolkit** — a TypeScript runtime that runs AI coding tasks through a *measured, gate-checked workflow* instead of one long, uncontrolled agent session. Built for Claude Code and OpenCode.

> **Note:** This package is experimental and intended for local, offline, project-focused use.

---

## The concept

Most agent tooling answers "did the model *say* it finished?" — agent-p answers **"can we prove it?"**:

1. **A deterministic workflow, not a free-running loop.** Every task runs through a fixed 9-phase pipeline (`understand → … → deliver`), and every step between phases has an explicit *condition* checked from one transitions table. If a condition is not met, the run stops — it does not improvise.
2. **Evidence, not assertions.** The workflow runs *your project's own checks* (vitest, tsc, any command) with no shell, time and output limits, and reproducibility checks. Trust and goal gates (0.75 / 1.0) are computed from measured results before anything is delivered.
3. **The real project is never the experiment.** Changes are made and tested on an isolated copy of the project. The original files are written only after review, verification, and — optionally — a human approval. All files land, or none do.

| Exit code | Status | Meaning |
| --------- | ----------- | ------------------------------------------ |
| 0 | `completed` | Every condition was met |
| 1 | `failed` | A phase failed, or the verdict is fail |
| 2 | `blocked` | A condition between two phases was not met |
| 3 | `waiting_approval` | A person must decide |

Everything is deterministic and auditable: handoff IDs are stable digests, evidence runs are hashed against the project tree, model calls are recorded to disk without keys, and hook events are redacted before they are stored.

## Architecture

```mermaid
flowchart TB
    CLI["CLI · commander<br/>bin/cli.js → agent-p"]

    subgraph D3["Workflow (D3)"]
        ENGINE["planning engine<br/>static · dynamic · quick"]
        EXEC["executor<br/>phase dispatch · checkpoints · resume"]
        TRANS["transitions<br/>one table, every step gated"]
        APPROVAL["approval<br/>off · on_risk · always"]
    end

    subgraph AGENTS["Agents · typed handoffs"]
        EXPERT["expert<br/>orchestrator"]
        SCOUT["scout<br/>context discovery"]
        BUILDER["builder<br/>change planning"]
        REVIEWER["reviewer · change-review"]
        VERIFIER["tester · verifier"]
    end

    subgraph SAFE["Measured delivery"]
        EVIDENCE["evidence<br/>runs your checks · no shell"]
        WORKSPACE["workspace<br/>snapshot + diff"]
        EDITOR["editor<br/>patch or one model call"]
        GATES["quality gates<br/>trust 0.75 · goal 1.0 · circuit breaker"]
    end

    subgraph INFRA["Infrastructure"]
        SEARCH["search<br/>ripgrep + BM25 · builtin fallback"]
        MEMORY["memory<br/>hot · warm · cold"]
        SKILLS["skills<br/>manifest + activation"]
        HOOKS["hooks<br/>policy · audit · redaction"]
        OBS["telemetry · evals"]
        DB[("SQLite<br/>better-sqlite3 / sql.js")]
    end

    CLI --> ENGINE --> EXEC --> EXPERT
    EXEC --> TRANS
    EXEC --> EVIDENCE
    EXEC --> APPROVAL
    EXPERT --> SCOUT & BUILDER & REVIEWER & VERIFIER
    BUILDER --> WORKSPACE --> EDITOR
    EVIDENCE --> GATES
    SCOUT --> SEARCH & MEMORY
    MEMORY --> DB
    HOOKS --> OBS
    CLI --> SKILLS
```

## The D3 workflow

The canonical 9-phase sequence, with the condition checked before each step. Unmet conditions stop the run with status `blocked` (exit code 2); a failed phase ends it with `failed` (exit code 1).

```mermaid
stateDiagram-v2
    direction TB
    state "implement-red" as implement_red
    state "build-green" as build_green
    state "waiting_approval" as waiting_approval
    state "done" as done

    understand --> design: has_requirements
    design --> plan: has_design
    plan --> implement_red: has_plan
    implement_red --> build_green: tests fail · or no new test
    build_green --> refactor: tests pass
    refactor --> review: always
    review --> verify: review approved
    verify --> deliver: verified · trust and goal gates open

    understand --> plan: quick workflow
    build_green --> verify: skip refactor

    verify --> waiting_approval: approval on_risk / always
    waiting_approval --> deliver: agents:approve

    deliver --> done: completed · exit 0

    note right of implement_red
        Any unmet condition stops the run:
        status blocked, exit code 2.
        The result lists every condition
        that was checked.
    end note
```

Workflow modes (`workflow.default` in config, or `--workflow`):

- **static** — full 9 phases, used with prepared changes (`--change`)
- **dynamic** — the planning engine routes by complexity profile
- **quick** — for small tasks: `understand → plan` shortcut, no review phase

Runs are checkpointed: `agents:workflow --resume --session <session>` re-enters at the next phase, skips completed phases deterministically, and re-runs the tests before delivery.

## The safe-change pipeline

A change is made and tested on a copy. The original project is written to only after every condition is met.

```mermaid
flowchart TB
    TASK["task + --files"] --> SNAP["workspace snapshots the project"]
    SNAP --> EDIT{"editor"}
    EDIT -->|--change| PATCH["prepared change.json<br/>find / replace per file"]
    EDIT -->|--edit| MODEL["one model call<br/>saved to .agent-p/model-calls/"]
    PATCH --> RUN
    MODEL --> RUN

    subgraph RUN["evidence · runs on the copy, no shell"]
        RED["implement-red<br/>the new test fails"] --> GREEN["build-green<br/>tests pass"] --> VERIFY["verify<br/>tests pass again · gates"]
    end

    RUN --> REV["change-review<br/>secrets · removed or altered tests · skipped tests"]
    REV --> GATE{"trust ≥ 0.75<br/>goal = 1.0"}
    GATE -->|closed| BLOCKED["blocked · exit 2"]
    GATE -->|open| ASK{"approval.mode"}
    ASK -->|off| DELIVER["deliver<br/>all files written back, or none"]
    ASK -->|on_risk / always| WAIT["waiting_approval · exit 3"]
    WAIT -->|agents:approve| DELIVER
    WAIT -->|agents:reject| REJECT["rejected"]
    DELIVER --> DONE["completed · exit 0"]
```

See [Changing code](#changing-code) for the change format and the builder model settings.

## Requirements

- Node.js `>=24`
- pnpm `10.30.3` (enforced via `only-allow pnpm`)

## Quick start

```bash
pnpm install
pnpm build
node bin/cli.js --help
```

Run a few common commands:

```bash
node bin/cli.js config:check
node bin/cli.js skills:suggest "typescript auth hardening" --agent reviewer
node bin/cli.js agents:quality "review this endpoint" --agent expert
```

After `pnpm build`, the CLI is also available as `agent-p` when installed.

## CLI reference

High-value commands (use `node bin/cli.js <command> --help` for full options):

| Command | Purpose |
| ------- | ------- |
| `config:check` | Validate runtime config |
| `db:check` | Verify database connectivity / driver setup |
| `skills:suggest <query>` | Suggest skills for a task |
| `skills:load <skillId>` | Load a skill with permission checks |
| `agents:scout\|builder\|tester\|reviewer\|verifier <query>` | Run one subagent |
| `agents:quality <query>` | Execute quality path with trust/goal controls |
| `agents:workflow [query]` | Plan or execute the D3 workflow (`--execute`, `--resume --session`, `--change`, `--edit`, `--files`, `--no-evidence`) |
| `agents:approve <session>` | Show the diff and approve a waiting change |
| `agents:reject <session>` | Reject a waiting change |
| `hooks:*` | Run hook runtimes with `--platform neutral\|claude\|opencode`; `hooks:config`, `hooks:audit-log` for governance |
| `debug agents\|memory\|search\|skills\|tokens\|hooks` | Diagnostics and observability |
| `stats` / `eval` | Telemetry summaries and evaluation scoring |

All structured outputs are JSON.

## Configuration

Runtime config lives in `.agent-p/config.yaml` (a template ships with the repo). Key sections:

<details>
<summary><b>evidence</b> — which checks run, and how they are isolated</summary>

```yaml
evidence:
  checks:
    - name: unit
      kind: test # its results give the test-pass rate
      command: node # started directly, without a shell
      args: ["node_modules/vitest/vitest.mjs", "run", "--reporter=json"]
      parser: vitest-json # or: tap, exit-code
    - name: types
      command: node
      args: ["node_modules/typescript/bin/tsc", "--noEmit"]
  coverage_file: coverage/lcov.info # optional; unknown coverage counts as 0
  timeout_ms: 120000
  require_failing_test: false # true: the change must start from a failing test
```

On Windows, start tools through `node` as above. Programs such as `pnpm` are `.cmd` files there and need a shell.
</details>

<details>
<summary><b>evidence.isolation</b> — what the checks are allowed to touch</summary>

```yaml
evidence:
  isolation:
    level: container # none (default), node or container
    image: node:24-slim # get it first: docker pull node:24-slim
```

- `none`: checks have all your rights. Do not use it on code that you do not trust.
- `node`: files outside the project cannot be read or written, and no other program starts. It runs only the command `node`, without coverage; use `args: ["--test-reporter=tap", "my.test.js"]`. Node.js does not call its permissions a protection against malicious code.
- `container`: only the project and the installed packages are there, without network. It needs Docker on Linux or macOS. A container shares the system kernel with your computer. Packages with compiled parts must fit the image.

The levels `node` and `container` do not pass on your environment variables, so your keys stay out.
</details>

<details>
<summary><b>builder.model</b> — how <code>--edit</code> reaches a language model</summary>

```yaml
builder:
  model:
    via: command # Claude Code, signed in with your plan; no API key
    command: claude
    args: ["-p", "--output-format", "json", "--tools", "", "--strict-mcp-config", "--no-session-persistence", "--model", "<full model name>"]
  # or
  # model:
  #   via: http
  #   model: <full model name>
  #   api_key_env: ANTHROPIC_API_KEY # the name of the variable, never the key
```

The request, settings and full answer are saved in `.agent-p/model-calls/`, without the key. They contain the text of the files named with `--files`.
</details>

<details>
<summary><b>approval</b> — when a person must decide before delivery</summary>

```yaml
approval:
  mode: on_risk # off (default), on_risk or always
```

The run then ends before delivery with status `waiting_approval` and exit code 3:

```bash
agent-p agents:approve <session> # shows the diff; needs a person at a terminal
agent-p agents:reject <session>
agent-p agents:workflow --resume --session <session> # tests again, then delivers
```

An approval counts for one diff and once. `on_risk` asks for changes by a model, medium review findings, deleted files, more than five files, and files that decide what runs (packages, build, pipelines, scripts). The record is a plain file: it does not stop somebody who can write to `.agent-p/`.
</details>

<details>
<summary><b>workflow · memory · hooks</b> — defaults</summary>

```yaml
workflow:
  default: dynamic
  static_override: true
  quick_threshold: 3

memory:
  hot: { maxSize: 10485760, ttlMs: 300000, maxEntries: 1000 }
  warm: { enabled: false, maxEntries: 10000, vacuumInterval: 86400000 } # second layer
  cold: { enabled: false, maxAgeDays: 30, archivePath: .agent-p/archives } # third layer

hooks:
  policy:
    profile: balanced # strict · balanced · permissive
  audit:
    enabled: true
    redactSensitive: true
```

Only the hot memory layer is connected by default; `memory.warm.enabled` and `memory.cold.enabled` connect the others.
</details>

## Changing code

A change is supplied as a prepared patch or produced by one model call, then proven on the copy before delivery:

```bash
agent-p agents:workflow "fix max" --files max.js --workflow static --execute --change change.json
```

`change.json` holds a prepared change. `find` must occur exactly once.

```json
{
  "tests": [{ "path": "min.test.js", "create": "..." }],
  "edits": [{ "path": "max.js", "find": "a < b", "replace": "a > b" }]
}
```

With `--edit` instead of `--change`, a language model is asked once (see `builder.model` above).

- Use `--workflow static`. Quick mode has no review.
- The review uses fixed rules: secrets, removed or altered tests, skipped tests, no new test. It does not judge whether the code is right.
- Use `--no-evidence` to supply trust values by hand; such results are marked `source: "supplied"`.

## Memory and search

### Three-layer memory

Memory is a ladder of three tiers: fast and small at the top, larger and more durable at the bottom. Every lookup walks down the ladder, and whatever it finds is pulled back up.

```mermaid
flowchart LR
    LOOKUP["lookup"] --> HOT["hot · LRU cache<br/>~1000 entries · 5 min TTL"]
    HOT -->|miss| WARM["warm · SQLite + FTS5<br/>~10000 entries"]
    WARM -->|miss| COLD["cold · JSONL archive<br/>~30 days"]
    WARM -->|hit · promote| HOT
    COLD -->|hit · promote| WARM
```

| Tier | What it is | How it is searched | Holds |
| ---- | ---------- | ------------------ | ----- |
| **hot** | in-memory LRU cache with a 5-minute TTL | scan of the cached entries | ~1,000 entries |
| **warm** | SQLite table with a full-text index | full-text query; falls back to `LIKE` matching when FTS5 is unavailable | ~10,000 entries |
| **cold** | append-only JSONL archive on disk | scan of the archived records | ~30 days |

- A lookup checks **hot → warm → cold**, in that order. A hit is promoted: a warm hit moves into hot, a cold hit into warm *and* hot.
- Only the hot layer is on by default; `memory.warm.enabled` and `memory.cold.enabled` connect the others.
- Every entry is scoped — `session`, `user`, `shared`, or per-agent `private` — and keys are partitioned by `scope + scopeId + key` on every tier, so one scope can never read another's entries.

### Project search

When an agent (usually `scout`) looks through the project, the search module runs a staged pipeline. Each stage can shrink or re-rank the hits, and the search never leaves the project root:

1. **ripgrep** scans the workspace for candidate lines (literal or regex mode). If ripgrep is not installed, a built-in text scan takes over automatically — regex searches still need ripgrep.
2. **tree-sitter** *(optional)* narrows long candidate lists structurally; it is skipped below a threshold and gives up after a short timeout.
3. **BM25** ranks the remaining hits by relevance.
4. **Jaccard** *(optional)* blends a similarity score into the ranking.

## Skills

A manifest-driven catalog (5 skills ship today: `typescript`, `react`, `nodejs-backend`, `jest-testing`, `security-review`) with semantic validation, a suggestion engine, and permission-checked loading. `skills:suggest <query>` ranks skills for a task; `skills:load <skillId>` loads one on demand. See [SKILLS.md](SKILLS.md) for the development skill inventory.

## Hooks and platform support

A platform-neutral hooks core (`session_start`, `pre_tool_use`, `post_tool_use`, `stop`, `notification`) with boundary translators for Claude Code and OpenCode:

```mermaid
flowchart LR
    CLAUDE["Claude Code events"] --> TR["boundary translators"]
    OC["OpenCode events"] --> TR
    TR --> CORE["neutral hooks core"]
    CORE --> POLICY["policy engine<br/>strict · balanced · permissive"]
    CORE --> AUDIT["audit trail<br/>redacted · append-only"]
    POLICY --> OUT["decision envelope<br/>neutral · claude · opencode"]
```

- Documented command patterns are checked before tool use (`hooks.policy.commandPatterns`).
- Secrets are removed from tool output before it is stored or passed on.
- `hooks.audit.sink: file` writes audit events to an append-only file.
- The stop hook blocks if the last workflow of the session was not delivered.

| | Claude Code | OpenCode |
| --- | --- | --- |
| Entry point | `CLAUDE.md` | `AGENTS.md` |
| Agents / commands / skills | `.claude/` | `.opencode/` |
| Hook support | full | parity event mappings |

See [PLATFORM.md](PLATFORM.md) for the full comparison.

## Observability

- Token usage warnings at 13k / 33k / 70k / 100k estimated tokens.
- JSONL telemetry with retention controls (`stats`, `debug tokens`).
- Evaluation scoring and self-learning pattern sink (`eval`).
- A circuit breaker with a half-open state guards quality-stage execution (`circuitBreakerRecoveryMs`, off by default).

## Development

Primary scripts:

- `pnpm lint` — ESLint checks for `src/` and `test/`
- `pnpm typecheck` — TypeScript no-emit checks
- `pnpm test` — unit/integration tests
- `pnpm test:e2e` — E2E lane (`vitest.e2e.config.ts`)
- `pnpm test:coverage` — coverage run
- `pnpm docs:check` — documentation consistency checks
- `pnpm docs:api` — generate API documentation via TypeDoc
- `pnpm build` — lint + docs check + compile + asset copy
- `pnpm verify:phase9` — full hard gate sequence

Recommended validation before PR:

```bash
pnpm verify:phase9
```

CI runs on every push to `main`: the Phase 9 gate, the test matrix (ubuntu / Windows, Node 24), E2E tests (ubuntu / Windows), and the documentation check.

## Project layout

```text
agent-p/
├── bin/                # CLI wrapper and build utility scripts
├── docs/               # architecture docs, guides, generated API reference
├── migrations/         # database migrations (committed as source of truth)
├── src/
│   ├── agents/         # expert orchestrator + scout/builder/tester/reviewer/verifier
│   ├── cli/            # commander CLI and command handlers
│   ├── config/         # Zod schema + YAML loader
│   ├── core/           # DI container, bootstrap, memory-layer connection
│   ├── db/             # SQLite driver selection, SQL safety, migrations
│   ├── editor/         # patch editor + one-shot model editor
│   ├── errors/         # typed error hierarchy
│   ├── evals/          # evaluation engine + self-learning sink
│   ├── evidence/       # measured test evidence: runner, parsers, isolation, tree hash
│   ├── hooks/          # neutral hook core, policy, audit, platform translators
│   ├── memory/         # hot/warm/cold tiers, scoped API, SQLite store
│   ├── quality/        # release gates + circuit breaker
│   ├── search/         # ripgrep + BM25 + builtin fallback
│   ├── skills/         # manifest, loader, registry, activation
│   ├── telemetry/      # JSONL telemetry, context-size warnings
│   ├── types/          # shared type contracts
│   ├── workflow/       # D3 engine, executor, transitions, approval, checkpoints
│   └── workspace/      # project snapshot + diff
├── test/               # unit / integration / e2e lanes
└── .agent-p/           # local runtime state (config template is tracked)
```

## Documentation

- [Architecture index](docs/README.md) — per-module deep dives (`docs/architecture/*`)
- [Workflow guide](docs/guides/workflow.md) — D3 planning/execution/resume operations
- [Testing guide](docs/guides/testing.md) — the Phase 9 gate and coverage strategy
- [CI/CD guide](docs/guides/cicd.md) — pipeline and exit-code contract
- [API reference](docs/api/) — generated TypeDoc output
- [ROADMAP.md](ROADMAP.md) · [PLAN.md](PLAN.md) · [KNOWLEDGE.md](KNOWLEDGE.md) · [SKILLS.md](SKILLS.md)

## Notes

- `migrations/` is intentionally tracked in git; do not add it to `.gitignore`.
- If this package is published to npm later, prefer a `files` allowlist in `package.json` over `.npmignore`.

## License

Apache License 2.0 — see [LICENSE](LICENSE).

