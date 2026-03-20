# BUILD.md

> **Execution Tracker for agent-p (TypeScript)**
> Version: **0.0.1** | Last Updated: 2026-03-06

> **Single Source of Truth**: [KNOWLEDGE.md](./KNOWLEDGE.md) - Version 0.0.1
> **Master Plan**: [PLAN.md](./PLAN.md)

---

## Skills Mapping

→ See: [SKILLS.md](./SKILLS.md) for available skills

| Phase                                    | Primary Skills                                            | Secondary Skills                                            |
| ---------------------------------------- | --------------------------------------------------------- | ----------------------------------------------------------- |
| **Phase 1: Project Foundation**          | `typescript-expert`, `typescript-best-practices`          | `zod-validation-utilities`, `javascript-testing-patterns`   |
| **Phase 2: Memory Module**               | `drizzle-orm-patterns`, `typescript-expert`               | `zod-validation-utilities`, `typescript-security-review`    |
| **Phase 3: Search Module**               | `typescript-best-practices`, `modern-javascript-patterns` | `typescript-expert`                                         |
| **Phase 4: Skills System**               | `clean-architecture`, `typescript-advanced-types`         | `typescript-best-practices`                                 |
| **Phase 5: Agents**                      | `clean-architecture`, `typescript-advanced-types`         | `typescript-best-practices`, `typescript-expert`            |
| **Phase 6: Quality Gates**               | `typescript-security-review`, `zod-validation-utilities`  | `typescript-best-practices`                                 |
| **Phase 7: Hooks**                       | `typescript-best-practices`, `zod-validation-utilities`   | `typescript-security-review`, `clean-architecture`          |
| **Phase 8A: Hooks Governance**           | `typescript-best-practices`, `zod-validation-utilities`   | `typescript-security-review`, `clean-architecture`          |
| **Phase 8B: Skill Catalog Expansion**    | `typescript-docs`, `typescript-best-practices`            | `clean-architecture`                                        |
| **Phase 9: Testing**                     | `typescript-unit-testing`, `typescript-e2e-testing`       | `javascript-testing-patterns`, `typescript-security-review` |
| **Phase 10: Evaluation & Observability** | `typescript-best-practices`, `typescript-expert`          | `clean-architecture`                                        |
| **D3 Workflow**                          | `clean-architecture`, `typescript-expert`                 | `typescript-best-practices`, `modern-javascript-patterns`   |

---

## Implementation Priorities

> The 10-phase sequential plan front-loads infrastructure. A more practical order:

| Priority | Phase                                  | Rationale                               |
| -------- | -------------------------------------- | --------------------------------------- |
| 1        | Phase 1: Foundation                    | Required — no code exists yet           |
| 2        | Phase 2: Memory (hot+warm+cold active) | Tiered lookup and promotion now active  |
| 3        | Phase 3: Search (full 4-stage active)  | Tree-sitter and Jaccard now integrated  |
| 4        | Phase 5: Agents (expert + scout only)  | Get orchestration working with 2 agents |
| 5        | Phase 9: Testing                       | Test what exists before building more   |
| 6        | Phase 4: Skills (5 skills, not 40)     | Prove the activation system works       |
| 7        | Phase 7: Hooks                         | Platform integration                    |
| 8        | Phase 6: Quality Gates                 | Add safety layer                        |
| 9        | Phase 10: Observability                | Measure what's running                  |
| 10       | D3 Workflow                            | Full workflow engine last               |

---

## Tech Stack

### Main Dependencies (Runtime)

| Component       | Lib Name        | Version   | Purpose                                         |
| --------------- | --------------- | --------- | ----------------------------------------------- |
| Language        | typescript      | `^5.9.3`  | Type-safe JavaScript                            |
| Runtime         | node            | `>=24`    | JavaScript runtime (supports native SQLite)     |
| Package Manager | pnpm            | `10.30.3` | Fast, disk-efficient package manager            |
| CLI             | commander       | `^14.0.3` | CLI argument parsing & commands                 |
| CLI Colors      | chalk           | `^5.6.2`  | Terminal string styling                         |
| Storage         | better-sqlite3  | `^12.6.2` | SQLite bindings (primary for local DB)          |
| Fallback        | sql.js          | `^1.12.0` | Pure JS SQLite (cross-platform fallback)        |
| Driver          | @libsql/client  | `^0.15.0` | libSQL/Turso client (future: remote DB support) |
| ORM             | drizzle-orm     | `^0.40.0` | Type-safe SQL query builder                     |
| Caching         | lru-cache       | `^11.2.6` | In-memory LRU cache (hot tier)                  |
| Validation      | zod             | `^4.3.6`  | Schema validation                               |
| YAML Parsing    | yaml            | `^2.8.2`  | Parse SKILL.md YAML frontmatter                 |
| Env Config      | dotenv          | `^17.3.1` | Load `.env` files                               |
| File Patterns   | glob            | `^13.0.6` | Match file patterns (`**/*.py`)                 |
| Tree-sitter     | web-tree-sitter | `^0.26.6` | AST parsing for code search                     |

### Dev Dependencies (Development)

| Component         | Lib Name          | Version   | Purpose                              |
| ----------------- | ----------------- | --------- | ------------------------------------ |
| Package Manager   | pnpm              | `10.30.3` | Fast, disk-efficient package manager |
| Migration         | drizzle-kit       | `^0.31.9` | Database migrations & schema push    |
| Testing           | vitest            | `^4.0.18` | Unit & integration testing           |
| Docs              | typedoc           | `^0.27.0` | API documentation generation         |
| Linting           | eslint            | `^10.0.2` | Code linting                         |
| ESLint Flat Base  | @eslint/js        | `^10.0.1` | ESLint v10 flat config base rules    |
| ESLint TS Support | typescript-eslint | `^8.56.1` | Type-aware linting for TypeScript    |
| ESLint Globals    | globals           | `^17.4.0` | Node/test global definitions         |
| Formatting        | prettier          | `^3.8.1`  | Code formatting                      |

---

## Phase 1: Project Foundation

→ See: BUILD.md Tech Stack (above), Part FB (DI Container), Part FC (Config Schema)

| Task                                             | Status  |
| ------------------------------------------------ | ------- |
| Initialize package.json                          | ✅ DONE |
| Create tsconfig.json                             | ✅ DONE |
| Set up CLI entry point                           | ✅ DONE |
| Create main index.ts                             | ✅ DONE |
| Set up test directory                            | ✅ DONE |
| Add input validation (Zod schemas)               | ✅ DONE |
| Run dependency audit                             | ✅ DONE |
| Implement DI Container (Part FB)                 | ✅ DONE |
| Implement Config Schema (Part FC)                | ✅ DONE |
| Create .agent-p/config.yaml                      | ✅ DONE |
| Set up SQLite (better-sqlite3 + sql.js fallback) | ✅ DONE |
| Create bin/build-sqlite.ts                       | ✅ DONE |
| Add postinstall script                           | ✅ DONE |

---

## Phase 1.5: Cross-Platform SQLite Setup

→ See: KNOWLEDGE.md Part FA2.4 (Cross-Platform SQLite Strategy)

| Task                                            | Status     |
| ----------------------------------------------- | ---------- |
| Add sql.js as optional dependency               | ✅ DONE    |
| Implement DatabaseManager with driver detection | ✅ DONE    |
| Add SQLite fallback to memory store             | ✅ DONE    |
| Create .github/workflows/ci.yml                 | ✅ DONE    |
| Test on Windows/macOS/Linux                     | ⏳ PENDING |

---

## Phase 2: Memory Module

→ See: KNOWLEDGE.md Part B, PLAN.md Implementation Phases

> **Priority Implementation**: Hot tier shipped first; warm/cold now activated in this pass.

| Task                                | Status  |
| ----------------------------------- | ------- |
| Set up Drizzle schema               | ✅ DONE |
| Create memory store (SQLite + FTS5) | ✅ DONE |
| Implement session scope             | ✅ DONE |
| Implement user scope                | ✅ DONE |
| Implement shared scope              | ✅ DONE |
| Implement private scope             | ✅ DONE |
| Implement hot tier (lru-cache)      | ✅ DONE |
| Implement warm tier                 | ✅ DONE |
| Implement cold tier                 | ✅ DONE |
| Create MemoryManager API            | ✅ DONE |
| Deterministic tier promotion rules  | ✅ DONE |
| Set up Drizzle migrations           | ✅ DONE |
| SQL injection prevention            | ✅ DONE |
| Scope isolation validation          | ✅ DONE |

---

## Phase 3: Search Module

→ See: KNOWLEDGE.md Part C, PLAN.md Implementation Phases

> **Priority Implementation**: Ripgrep + BM25 shipped first; Tree-sitter/Jaccard now activated.

| Task                          | Status  |
| ----------------------------- | ------- |
| Implement Ripgrep Stage 1     | ✅ DONE |
| Implement Tree-sitter Stage 2 | ✅ DONE |
| Implement BM25 Stage 3        | ✅ DONE |
| Implement Jaccard Stage 4     | ✅ DONE |
| Create Search API             | ✅ DONE |
| Search query sanitization     | ✅ DONE |
| Path traversal prevention     | ✅ DONE |
| Stage fallback metadata       | ✅ DONE |

---

## Phase 4: Skills System

→ See: KNOWLEDGE.md Part D, PLAN.md Vision

> **Priority Implementation**: Start with 5 skills to prove activation system. Expand to 40 later.

| Task                                         | Status      |
| -------------------------------------------- | ----------- |
| Create skills.json                           | ✅ DONE     |
| Implement skill loader                       | ✅ DONE     |
| Implement auto-activation                    | ✅ DONE     |
| Implement skill registry                     | ✅ DONE     |
| Skill manifest validation                    | ✅ DONE     |
| Trigger pattern sanitization                 | ✅ DONE     |
| Integrate bootstrap container in CLI runtime | ✅ DONE     |
| Copy skills manifest into dist build output  | ✅ DONE     |
| ~~Create 40 SKILL.md files~~                 | ⏳ DEFERRED |

---

## Phase 5: Agents

→ See: KNOWLEDGE.md Part Z4, PLAN.md Vision

> **Priority Implementation**: Expert + five subagent scaffolds complete. Gate automation and workflow retries remain for later phases.

| Task                                                               | Status  |
| ------------------------------------------------------------------ | ------- |
| Create expert (orchestrator)                                       | ✅ DONE |
| Create scout subagent                                              | ✅ DONE |
| Create builder subagent (scaffold)                                 | ✅ DONE |
| Create tester subagent (scaffold)                                  | ✅ DONE |
| Create reviewer subagent (scaffold)                                | ✅ DONE |
| Create verifier subagent (scaffold)                                | ✅ DONE |
| Agent message validation                                           | ✅ DONE |
| Handoff protocol verification                                      | ✅ DONE |
| Add lifecycle metadata (`handoffId`, `parentHandoffId`, `attempt`) | ✅ DONE |
| Deterministic multi-hop integration baseline coverage              | ✅ DONE |

### Phase 5 Verification Baseline (2026-03-06)

- Full quality pipeline passes: `pnpm typecheck`, `pnpm lint`, `pnpm test`, `pnpm test:e2e`, `pnpm build`
- Integration workflow baseline now asserts deterministic handoff lineage:
  - `expert -> scout -> builder -> tester`
  - `parentHandoffId` linkage is validated in integration tests

---

## Phase 6: Quality Gates

→ See: KNOWLEDGE.md Part E2, PLAN.md Implementation Phases

| Task                                                      | Status  |
| --------------------------------------------------------- | ------- |
| Define expert quality composition policy contract         | ✅ DONE |
| Implement `composeQualityPath()` planning in expert       | ✅ DONE |
| Preserve deterministic parent lineage across quality path | ✅ DONE |
| Add CLI golden snapshots for all agent command outputs    | ✅ DONE |
| Implement `executeQualityPath()` runtime orchestration    | ✅ DONE |
| Route CLI quality flow to runtime execution               | ✅ DONE |
| Implement Trust Gate runtime enforcement                  | ✅ DONE |
| Implement Goal Gate runtime enforcement                   | ✅ DONE |
| Centralize quality execution policy defaults              | ✅ DONE |
| Add deterministic gate skip-reason mapping                | ✅ DONE |
| Add CLI-level skip/continue coverage                      | ✅ DONE |
| Implement Trust Score Calculator                          | ✅ DONE |
| Implement Dangerous Pattern Detection                     | ✅ DONE |
| Add Importance/Stability fields                           | ✅ DONE |
| Implement Rate Limiting                                   | ✅ DONE |
| Implement Circuit Breaker                                 | ✅ DONE |
| Implement Retry Limits                                    | ✅ DONE |
| Implement Error Recovery                                  | ✅ DONE |

### Phase 6 Verification Baseline (2026-03-06)

- Quality composition and execution are deterministic and policy-driven (`tester -> reviewer -> verifier` by default).
- Runtime quality orchestration is wired through CLI command `agents:quality <query>`.
- Unit/integration tests cover gate skip vs continue semantics and invalid lineage/attempt rejection.
- Existing CLI snapshots remain stable for pre-existing commands.
- Quality runtime now enforces dangerous-pattern failure reasons and includes resilient stage execution controls.
- `agents:quality` output contract is versioned (`contractVersion: 1.1.0`) with snapshot matrix coverage.

---

## Phase 7 + Phase 8A: Hooks Runtime + Governance

→ See: KNOWLEDGE.md Part E (Platform Compatibility)

| Task                                                 | Status  |
| ---------------------------------------------------- | ------- |
| SessionStart hook                                    | ✅ DONE |
| PreToolUse hook                                      | ✅ DONE |
| PostToolUse hook                                     | ✅ DONE |
| Stop hook                                            | ✅ DONE |
| Notification hook                                    | ✅ DONE |
| Shared policy engine                                 | ✅ DONE |
| Shared audit logger/sink                             | ✅ DONE |
| `hooks:config` command                               | ✅ DONE |
| `hooks:audit-log` command                            | ✅ DONE |
| Policy profiles (`strict`, `balanced`, `permissive`) | ✅ DONE |
| Tool/category policy overrides                       | ✅ DONE |
| `strictMode` <-> `profile` config migration          | ✅ DONE |
| CLI snapshot contract for `hooks:config`             | ✅ DONE |
| CLI snapshot contract for `hooks:audit-log`          | ✅ DONE |
| Hook input validation                                | ✅ DONE |
| Hook output sanitization                             | ✅ DONE |

### Phase 7 + Phase 8A Verification Baseline (2026-03-06)

- Implemented neutral hooks runtime contracts for `session_start`, `pre_tool_use`, `post_tool_use`, `stop`, and `notification`.
- Added deterministic hook runtimes with explicit skip/execute status and bounded reason codes.
- Added Claude boundary translators for hook input/output decision formats.
- Added OpenCode boundary translators with parity mappings:
  - `session.created -> session_start`
  - `tool.execute.before -> pre_tool_use`
  - `tool.execute.after -> post_tool_use`
  - `session.idle -> stop`
  - `tui.toast.show -> notification`
- Added CLI commands for all hook events with `--platform neutral|claude|opencode` output targets.
- Added centralized hook governance controls in config: `hooks.policy.*` and `hooks.audit.*`.
- Added policy extensibility controls: profile defaults plus scoped overrides (`toolOverrides`, `categoryOverrides`) with deterministic precedence (`profile -> category -> tool`).
- Added backward-compatible load-time migration between legacy `strictMode` and profile-based policy config.
- Added governance diagnostics CLI commands: `hooks:config` and `hooks:audit-log`.
- Added snapshot contract coverage for both governance diagnostics commands to detect output drift early.
- Added integration coverage for strict policy parity and full lifecycle ordered JSONL audit entries.

---

## Phase 8B: Skill Catalog Expansion (40 Skills)

→ See: KNOWLEDGE.md Part D (Skill System)

> **Priority Implementation**: Partial activation pass complete (5/40 trial + permissions).

| Task                                                             | Status  |
| ---------------------------------------------------------------- | ------- |
| Curate trial skill set (5/40)                                    | ✅ DONE |
| Configure triggers (frontmatter primary, triggers.json fallback) | ✅ DONE |
| Set up permission controls per-agent                             | ✅ DONE |
| Test auto-activation with progressive loading                    | ✅ DONE |
| Skill content sanitization                                       | ✅ DONE |

### Phase 8B Completion Update (2026-03-06)

- Completed trigger source parity in skills loader with `SKILL.md` frontmatter as primary trigger source and `triggers.json` as explicit fallback when frontmatter triggers are unavailable.
- Added skill-content sanitization hardening for loader and activation inputs (control-character stripping, whitespace normalization, deterministic dedupe).
- Added focused regression coverage for loader hydration, activation sanitization, and CLI `skills:suggest`/`skills:load` contract stability.
- Added integration-smoke `triggerSources.frontmatterPath` entries for selected trial skills in `src/skills/skills.json` using real `.opencode/skills/*/SKILL.md` files.

---

## Phase 9: Testing (Complete)

→ See: KNOWLEDGE.md Part Z12 (Testing Strategy)

### Phase 9 Pre-Start Sync (2026-03-06)

- Objective: harden and organize the testing layer before new feature expansion.
- Context alignment source-of-truth checked: `KNOWLEDGE.md` (Z12 testing strategy) and `PLAN.md` (Phase 9 testing focus).
- Starting baseline already available:
  - `vitest` unit/integration execution is active (`pnpm test`)
  - focused integration lane is active via `pnpm test:e2e` (`test/integration`)
  - full quality gate is green: `pnpm typecheck && pnpm lint && pnpm test && pnpm test:e2e && pnpm build`
- Scope for Phase 9 kickoff:
  - formalize dedicated E2E structure and environment conventions
  - expand boundary/security scenario coverage
  - keep deterministic snapshot and governance test contracts stable

| Task                                     | Status  |
| ---------------------------------------- | ------- |
| Set up Vitest (vitest.config.ts)         | ✅ DONE |
| Set up E2E config (vitest.e2e.config.ts) | ✅ DONE |
| Create test/setup.ts (global setup)      | ✅ DONE |
| Create test/helpers/ (mock utilities)    | ✅ DONE |
| Create test/unit/ structure              | ✅ DONE |
| Create test/integration/ structure       | ✅ DONE |
| Create test/e2e/ structure               | ✅ DONE |
| Memory module unit tests                 | ✅ DONE |
| Search module unit tests                 | ✅ DONE |
| Skills module unit tests                 | ✅ DONE |
| Agents module unit tests                 | ✅ DONE |
| Quality runtime/gate tests               | ✅ DONE |
| Workflow module unit tests (D3 scope)    | ✅ DONE |
| Utils module unit tests                  | ✅ DONE |
| Integration tests (module boundaries)    | ✅ DONE |
| E2E tests (critical paths)               | ✅ DONE |
| Security test cases                      | ✅ DONE |

### Phase 9 Entry Checklist

| Entry Check                                                        | Status  |
| ------------------------------------------------------------------ | ------- |
| Docs and tracker alignment completed (`docs/` + `BUILD.md`)        | ✅ DONE |
| Dedicated E2E directory/config decision captured                   | ✅ DONE |
| Testing helper conventions (`test/setup.ts`, `test/helpers/*`) set | ✅ DONE |
| Coverage target and gating thresholds written for Phase 9          | ✅ DONE |
| Security-oriented negative path matrix defined                     | ✅ DONE |

### Phase 9 Progress Update (2026-03-06)

- Added dedicated E2E config and folder baseline (`vitest.e2e.config.ts`, `test/e2e/`, `test/helpers/`, `test/setup.ts`).
- Added CLI smoke E2E coverage for governance-critical paths (`hooks:config`, `hooks:pre-tool-use`, `hooks:post-tool-use`).
- Added focused contract gate command: `pnpm test:contracts`.
- Added aggregate verification command: `pnpm verify:phase9`.
- Restored `pnpm test:coverage` into `verify:phase9` after successful `@vitest/coverage-v8` installation.
- Added targeted translator and database fallback branch tests to raise branch confidence (`test/unit/hooks-translators.test.ts`, `test/unit/database-manager.test.ts`).
- Verification executed and green (full gate):
  - `pnpm typecheck`
  - `pnpm lint`
  - `pnpm test`
  - `pnpm test:contracts`
  - `pnpm test:e2e`
  - `pnpm test:coverage`
  - `pnpm build`
  - `pnpm docs:check`

### Phase 9 Completion Marker

- Status: ✅ COMPLETE for current implementation scope.
- CI hard gate now includes `pnpm verify:phase9`.
- Workflow-module testing now includes D3 engine/executor/checkpoint coverage.

### Phase 9 Acceptance Evidence

- Local aggregate gate command: `pnpm verify:phase9`.
- CI job name: `Phase 9 Gate (ubuntu, Node 24)` (`phase9`).

### Phase 9 Failure Triage

- Native SQLite check failed (`db:check`): run `node bin/cli.js db:check`; if output is `{"driver":"sql.js","isFallback":true}`, rebuild native dependency with `pnpm rebuild better-sqlite3` and rerun `pnpm verify:phase9`.
- Coverage gate failed (`branches >= 78`): run `pnpm test:coverage` and add behavior-focused branch tests in affected modules before rerunning `pnpm verify:phase9`.
- E2E gate failed (`test:e2e`): run `pnpm test:e2e` directly with `vitest.e2e.config.ts`, fix failing path, then rerun full `pnpm verify:phase9`.

---

## Phase 9.5: Documentation

→ See: KNOWLEDGE.md Part Z13 (Documentation Structure)

| Task                                  | Status  |
| ------------------------------------- | ------- |
| Create docs/architecture/ overview.md | ✅ DONE |
| Create docs/architecture/ agents.md   | ✅ DONE |
| Create docs/architecture/ memory.md   | ✅ DONE |
| Create docs/architecture/ search.md   | ✅ DONE |
| Create docs/architecture/ skills.md   | ✅ DONE |
| Create docs/architecture/ workflow.md | ✅ DONE |
| Create docs/architecture/ quality.md  | ✅ DONE |
| Create docs/guides/ contributing.md   | ✅ DONE |
| Create docs/guides/ testing.md        | ✅ DONE |
| Create docs/guides/ skills.md         | ✅ DONE |
| Create docs/guides/ workflow.md       | ✅ DONE |
| Create docs/CHANGELOG.md              | ✅ DONE |
| Create bin/docs-verify.ts script      | ✅ DONE |
| Add docs:check to build pipeline      | ✅ DONE |

---

## Phase 9.7: Problems & Solutions Implementation

→ See: KNOWLEDGE.md Part Z14 (Problems and Solutions)

| Task                                                   | Status  |
| ------------------------------------------------------ | ------- |
| Implement SearchContext in pipeline.ts (Problem A)     | ✅ DONE |
| Implement hardcoded skill list for testing (Problem B) | ✅ DONE |
| Implement load_skill() tool (Problem B)                | ✅ DONE |
| Implement suggest_skills() function (Problem B)        | ✅ DONE |
| Implement Workflow FSM with 9 D3 phases (Problem C)    | ✅ DONE |

---

## Phase 10: Evaluation & Observability

→ See: KNOWLEDGE.md Part H (Evaluation & Observability)

| Task                                            | Status  |
| ----------------------------------------------- | ------- |
| Define telemetry event schema (JSONL authority) | ✅ DONE |
| Implement session metrics tracker               | ✅ DONE |
| Implement cost tracking middleware              | ✅ DONE |
| Implement skill effectiveness tracker           | ✅ DONE |
| Add self-learning hook (PostToolUse)            | ✅ DONE |
| Create debug CLI commands                       | ✅ DONE |
| Add stats command (session metrics)             | ✅ DONE |
| Add eval command (run evaluation)               | ✅ DONE |
| Implement progress report format                | ✅ DONE |
| Set up JSONL storage for patterns               | ✅ DONE |
| Add first-class search telemetry events         | ✅ DONE |
| Add JSONL retention/prune controls              | ✅ DONE |
| Add debug command snapshot integration coverage | ✅ DONE |

Storage authority decision: Phase 10 telemetry/evals persist in JSONL (no
telemetry SQLite database in current architecture).

---

## D3 Workflow Implementation

→ See: KNOWLEDGE.md Part M (D3 Workflow), PLAN.md Section D3 Workflow

| Task                                       | Status  |
| ------------------------------------------ | ------- |
| Create workflow engine                     | ✅ DONE |
| Implement Phase 1 (Understand) runtime     | ✅ DONE |
| Implement Phase 2 (Design) runtime         | ✅ DONE |
| Implement Phase 3 (Plan) runtime           | ✅ DONE |
| Implement Phase 4 (TDD RED) runtime        | ✅ DONE |
| Implement Phase 5 (TDD GREEN) runtime      | ✅ DONE |
| Implement Phase 6 (Refactor) runtime       | ✅ DONE |
| Implement Phase 7 (Review Panel) runtime   | ✅ DONE |
| Implement Phase 8A/8B (Verify) runtime     | ✅ DONE |
| Implement Phase 9 (Deliver) runtime        | ✅ DONE |
| Add workflow CLI flags                     | ✅ DONE |
| Add workflow execution/resume CLI controls | ✅ DONE |
| Implement dynamic mode detection           | ✅ DONE |
| Add checkpoint persistence + resume        | ✅ DONE |
| Add cache/reindex runtime integration      | ✅ DONE |
| Add cross-session planning artifact reuse  | ✅ DONE |
| Add deep/quick mode                        | ✅ DONE |

### D3 Workflow Baseline (2026-03-06)

- Added `src/workflow/` engine with typed 9-phase planning, dynamic/static/quick mode resolution, and deterministic transition guards.
- Added CLI command `agents:workflow <query>` with workflow/analysis flags and complexity hints (`--workflow`, `--mode`, `--file-count`, `--pattern-count`).
- Added unit coverage for workflow resolution and transition behavior in `test/unit/workflow-engine.test.ts`.

### D3 Workflow Runtime + Resume (2026-03-06)

- Added `src/workflow/executor.ts` for deterministic phase execution across scout/tester/builder/reviewer/verifier.
- Added `src/workflow/checkpoint-store.ts` with persisted session checkpoints (next phase index, failures, artifacts, evolving context).
- Extended CLI command to `agents:workflow [query]` with `--execute` and `--resume` support; execution payload now includes resume metadata (`contractVersion: 1.1.0`).
- Added resume coverage for partial success and failed-run recovery, including fail-fast and continue-on-failure scenarios.

### D3 Workflow Cache + Reindex Runtime (2026-03-06)

- Added cache-aware execution boundaries in `src/workflow/executor.ts` with deterministic phase reuse from persisted checkpoints.
- Added reindex replay controls from design-stage boundaries, with downstream deterministic replay and explicit phase provenance (`runtime|cache|reindexed`).
- Persisted runtime cache/reindex metadata into checkpoint session state (`D3WorkflowCheckpoint.runtime`) and execution payload runtime metadata.
- Extended CLI `agents:workflow [query]` with Step 3 controls: `--no-cache` and `--reindex`.
- Expanded tests for cache hit/miss behavior, reindex replay behavior, mixed cached/runtime lineage continuity, and contract-version stability.
- Integrated cross-session planning artifact lifecycle reuse: when plan shape matches, design-stage artifacts are reused across sessions while develop/deliver phases execute in-session.
- Hardened planning artifact index lifecycle with stale-entry cleanup, corruption-safe fallback, and configurable retention limits.
- Added reuse-guard hardening for partial matches by requiring complexity/skipped-phase parity and rejecting cache reuse when requested file/domain hints drift.

### Post-Verdict Hardening Sprint (2026-03-06)

- Step 1 Security hardening completed:
  - Added shared path hardening utilities and applied them to telemetry/evals JSONL writers.
  - Hardened ripgrep invocation to use explicit `-e` pattern semantics.
- Step 2 Runtime boundary type safety completed:
  - Added strict workflow checkpoint schemas and runtime parsing.
  - Enforced phase/artifact compatibility validation at checkpoint boundaries.
- Step 3 Memory isolation completed:
  - Added `MemoryManager.searchSession(term, sessionId, limit?)` for explicit scope-bound retrieval.
  - Switched scout memory integration from cross-scope `searchAll` to session-scoped `searchSession`.
- Step 4 Test reinforcement completed:
  - Added unit/integration regressions for cross-session memory isolation and scout memory-note behavior.
  - Validation gate passed: focused vitest lane, `pnpm typecheck`, `pnpm lint`.
- Step 5 tracker/docs alignment completed:
  - Updated `docs/architecture/agents.md`, `docs/architecture/memory.md`, `docs/CHANGELOG.md`, and root `CHANGELOG.md`.

---

> **Single Source of Truth**: [KNOWLEDGE.md](./KNOWLEDGE.md) - Version 0.0.1
> **Master Plan**: [PLAN.md](./PLAN.md)
