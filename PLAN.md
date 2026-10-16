# agent-p — Master Plan

> Multi-Agent Orchestration & Context Engineering Framework
> Version: **0.0.1** | Generated: 2026-03-05

> **Single Source of Truth**: [KNOWLEDGE.md](./KNOWLEDGE.md) - Version 0.0.1
> **Execution Tracker**: [BUILD.md](./BUILD.md)

---

## Vision

Multi-agent orchestration framework for Claude Code and OpenCode with D3 Workflow system

---

## Architecture

```
┌─────────────────────────────────────────────────────────────────────────────┐
│                              agent-p SYSTEM                                 │
├─────────────────────────────────────────────────────────────────────────────┤
│                                                                             │
│   USER QUERY                                                                │
│        │                                                                    │
│        ▼                                                                    │
│   ┌─────────────────────────────────────────────────────────────────┐       │
│   │                    ORCHESTRATOR (expert)                        │       │
│   │                    - Coordinates all subagents                  │       │
│   │                    - Manages context files                      │       │
│   └─────────────────────────────────────────────────────────────────┘       │
│        │                                                                    │
│        ▼                                                                    │
│   ┌─────────┐    ┌─────────┐    ┌─────────┐    ┌─────────┐    ┌─────────┐   │
│   │  SCOUT  │───▶ BUILDER  ───▶  TESTER   ───▶ REVIEWER ───▶ VERIFIER     │
│   └─────────┘    └─────────┘    └─────────┘    └─────────┘    └─────────┘   │
│        │              │              │              │              │        │
│        └──────────────┴──────────────┴──────────────┴──────────────┘        │
│        │                                                                    │
│        ▼                                                                    │
│   ┌─────────────────────────────────────────────────────────────────┐       │
│   │                          MEMORY                                 │       │
│   │   hot (lru-cache)  →  warm (SQLite+FTS5)  →  cold (JSONL)       │       │
│   └─────────────────────────────────────────────────────────────────┘       │
│                                                                             │
│   ┌─────────────────────────────────────────────────────────────────┐       │
│   │                          SEARCH                                 │       │
│   │   Ripgrep  →  Tree-sitter  →  BM25  →  Jaccard                  │       │
│   └─────────────────────────────────────────────────────────────────┘       │
│                                                                             │
└─────────────────────────────────────────────────────────────────────────────┘
```

---

## D3 Workflow

```
┌─────────────────────────────────────────────────────────────────────────────┐
│                         D3 WORKFLOW (9 Phases)                              │
├─────────────────────────────────────────────────────────────────────────────┤
│                                                                              │
│   DESIGN              DEVELOP                  DELIVER                       │
│   ═══════            ════════                ════════                       │
│                                                                              │
│   ┌──────────┐       ┌──────────┐           ┌──────────┐                   │
│   │ Phase 1  │       │ Phase 4  │           │ Phase 7  │                   │
│   │Understand│       │Implement │──────────▶│ Review   │                   │
│   └────┬─────┘       │  (RED)   │           │(3-panel) │                   │
│        │              └────┬─────┘           └────┬─────┘                   │
│        │                   │                      │                         │
│   ┌────▼─────┐       ┌────▼─────┐           ┌────▼─────┐                   │
│   │ Phase 2  │       │ Phase 5  │           │ Phase 8  │                   │
│   │  Design  │       │  Build   │──────────▶│ Verify   │                   │
│   └────┬─────┘       │ (GREEN)  │           └────┬─────┘                   │
│        │              └────┬─────┘                │                         │
│        │                   │                      │                         │
│   ┌────▼─────┐       ┌────▼─────┐           ┌────▼─────┐                   │
│   │ Phase 3  │       │ Phase 6  │           │ Phase 9  │                   │
│   │   Plan   │       │Refactor  │──────────▶│ Deliver  │                   │
│   └──────────┘       └──────────┘           └──────────┘                   │
│                                                                              │
└─────────────────────────────────────────────────────────────────────────────┘
```

---

## Evaluation & Observability

```
┌─────────────────────────────────────────────────────────────────────────────┐
│                    EVALUATION & OBSERVABILITY                              │
├─────────────────────────────────────────────────────────────────────────────┤
│                                                                              │
│   ┌─────────────────────────────────────────────────────────────────┐       │
│   │                      TELEMETRY PIPELINE                          │       │
│   │                                                                  │       │
│   │   ┌──────────┐   ┌──────────┐   ┌──────────┐   ┌──────────┐   │       │
│   │   │  AGENT   │   │  SKILLS  │   │ MEMORY   │   │ SEARCH   │   │       │
│   │   │ METRICS  │   │ METRICS  │   │ METRICS  │   │ METRICS  │   │       │
│   │   └────┬─────┘   └────┬─────┘   └────┬─────┘   └────┬─────┘   │       │
│   │        │              │              │              │          │       │
│   │        └──────────────┴──────────────┴──────────────┘          │       │
│   │                             │                                    │       │
│   │                             ▼                                    │       │
│   │                    ┌─────────────────┐                          │       │
│   │                    │  COST TRACKING  │                          │       │
│   │                    │   MIDDLEWARE    │                          │       │
│   │                    └────────┬────────┘                          │       │
│   │                             │                                    │       │
│   │        ┌────────────────────┼────────────────────┐            │       │
│   │        │                    │                    │            │       │
│   │        ▼                    ▼                    ▼            │       │
│   │   ┌─────────┐        ┌─────────────┐     ┌───────────┐       │       │
│   │   │ Session │        │   JSONL     │     │  JSONL    │       │       │
│   │   │ .jsonl  │        │  Patterns   │     │  Tokens   │       │       │
│   │   └─────────┘        └─────────────┘     └───────────┘       │       │
│   └─────────────────────────────────────────────────────────────────┘       │
│                                                                              │
│   ┌─────────────────────────────────────────────────────────────────┐       │
│   │                        DEBUG CLI                                 │       │
│   │   agent-p stats | eval | debug agents | debug skills | ...     │       │
│   └─────────────────────────────────────────────────────────────────┘       │
│                                                                              │
└─────────────────────────────────────────────────────────────────────────────┘
```

### Evaluation Metrics

| Category   | Metric              | Source             |
| ---------- | ------------------- | ------------------ |
| **Agent**  | Trust Score         | My-Jogyo           |
| **Agent**  | Success Rate        | Handoff completion |
| **Agent**  | Token Cost          | Per execution      |
| **Agent**  | Latency             | Timestamps         |
| **Skill**  | Activation Accuracy | Trigger logger     |
| **Skill**  | Helpfulness Score   | User feedback      |
| **Memory** | Hit/Miss Rate       | Tier queries       |
| **Search** | Stage Latency       | Pipeline timing    |

### Storage Structure

```
.agent-p/
├── telemetry/              # Observability (tracing, tracking)
│   ├── sessions/{run_id}.jsonl        # Session events
│   ├── metrics/{date}.jsonl           # Daily aggregates
│   ├── progress/{session_id}.jsonl    # ProgressReport stream
│   └── tokens/{stream}/{id}.jsonl     # Token/cost streams
│
└── evals/                  # Evaluations & Scoring
    ├── skills/{skill_name}.jsonl      # Skill effectiveness
    └── feedback/feedback.jsonl         # User feedback
```

| Directory    | Purpose                                                  |
| ------------ | -------------------------------------------------------- |
| `telemetry/` | Observability (latency, traces, system metrics)          |
| `evals/`     | Evaluation (trust scores, success rates, skill accuracy) |

Storage authority for observability/evals is JSONL-only.

---

## Tech Stack

→ See: [BUILD.md Tech Stack](./BUILD.md#tech-stack)

---

## Implementation Phases

| Phase | Focus                      | Agent(s)                      | Deliverables                                                  |
| ----- | -------------------------- | ----------------------------- | ------------------------------------------------------------- |
| 1     | Project Foundation         | -                             | package.json, CLI, tsconfig                                   |
| 2     | Memory Module              | -                             | SQLite, 4 scopes, 3 tiers                                     |
| 3     | Search Module              | -                             | 4-stage pipeline                                              |
| 4     | Skills System              | -                             | 40 skills, triggers                                           |
| 5     | Agents                     | Expert + 5 subagent scaffolds | Typed lifecycle handoffs + deterministic multi-hop baseline   |
| 6     | Quality Gates              | -                             | Policy-composed quality path + trust/goal gate runtime wiring |
| 7     | Hooks                      | -                             | 5 platform hooks                                              |
| 8     | 40 Skills                  | -                             | SKILL.md files                                                |
| 9     | Testing                    | -                             | Vitest suite, E2E, coverage                                   |
| 9.5   | Documentation              | -                             | docs/, build enforcement                                      |
| 10    | Evaluation & Observability | -                             | Telemetry, metrics, debug CLI                                 |

→ See [BUILD.md](./BUILD.md) for detailed task lists

## Phase 5 Status (Scaffold Expansion)

- Completed:
  - `TesterSubagent`, `ReviewerSubagent`, and `VerifierSubagent` scaffold implementations
  - lifecycle metadata on handoffs (`handoffId`, `parentHandoffId`, `attempt`)
  - deterministic handoff ID generation in `ExpertOrchestrator`
  - CLI + DI wiring for all five subagents
  - deterministic multi-hop integration coverage (`expert -> scout -> builder -> tester`)
- Pending for later phases:
  - none for scaffold scope (gate runtime completed in Phase 6; workflow state transitions implemented in D3)

## Phase 6 Status (Quality Runtime Integrated)

- Completed:
  - quality-path composition + runtime execution (`composeQualityPath` + `executeQualityPath`)
  - optional stage policy flags (`includeTester`, `includeReviewer`, `includeVerifier`)
  - centralized gate policy defaults (`minTrustScore=0.75`, `minGoalCompletion=1.0`, continue flags false)
  - deterministic skip-reason mapping (`trust_gate`, `goal_gate`)
  - lineage propagation through composed handoff chain (`parentHandoffId`)
  - CLI runtime entrypoint `agents:quality <query>` for gate-aware execution
  - CLI-level tests for skip vs continue behavior
  - dangerous-pattern detection and reason-code propagation in reviewer/verifier stages
  - resilience controls in quality execution (timeout, retry, fail-open/fail-closed, circuit breaker)
  - versioned quality contract payload with snapshot matrix coverage
  - expanded verifier trust-score model with weighted evidence adapters
- Pending for later phases:
  - adaptive rate-limiting policies and recovery state transitions

## D3 Workflow Status (Planner + Runtime + Resume)

- Completed:
  - typed D3 workflow engine scaffold (`src/workflow/`) with 9-phase sequence modeling
  - workflow mode resolution (`dynamic` default, `static`, `quick`) with dynamic thresholding
  - deep/quick analysis mode auto-detection (`15+ files` OR `4+ patterns` => deep)
  - deterministic transition guard APIs for phase advancement
  - CLI planning command `agents:workflow <query>` with workflow and complexity flags
  - runtime executor baseline across all D3 phases with deterministic handoff lineage
  - checkpoint persistence and `--resume --session <id>` support without re-running completed phases
  - cache-aware runtime reuse for repeated execution against reusable checkpoints (`useCache` default on)
  - cross-session planning artifact lifecycle integration for design-stage cache reuse when plan signatures match
  - planning artifact index hardening (stale-entry cleanup, corruption tolerance, retention limits)
  - stricter cache reuse guards for partial plan matches (complexity/signature parity + request-hint drift checks)
  - reindex-aware replay controls from the design stage (`reindex`) with deterministic downstream phase ordering
  - phase-level runtime provenance (`source: runtime|cache|reindexed`) and cache hit/miss metadata
  - CLI execution controls for Step 3 (`--no-cache`, `--reindex`) while preserving planning-only contract behavior
  - expanded unit/integration coverage for cache hits, reindex replay, mixed cached/runtime lineage, and contract stability
  - versioned execution/resume CLI contract payload (`contractVersion: 1.1.0`)
- Pending for later phases:
  - none for D3 Step 3 scope

## Phase 8B QA Hardening Status (Post-Verdict)

- Completed in priority order:
  - Step 1: Security hardening
    - path/file identifier sanitization and root-confined resolution
    - ripgrep pattern argument hardening with explicit `-e`
  - Step 2: Runtime boundary type safety
    - schema-validated checkpoint/context/artifact parsing
    - strict phase/artifact compatibility checks
  - Step 3: Memory isolation
    - removed scout cross-scope memory search path
    - scout memory context is now session-scoped (`searchSession`)
  - Step 4: Test reinforcement
    - added regression coverage for session-only scout memory behavior and cross-session isolation
  - Step 5: tracker/docs alignment and changelog closeout

## Deferred Track Activation Status (2026-03-06)

- Warm/cold memory tiers are active for tiered lookup + deterministic promotion.
- Search pipeline now runs full 4-stage flow:
  - Stage 1 `ripgrep`
  - Stage 2 `tree-sitter` (best-effort fallback mode)
  - Stage 3 `BM25`
  - Stage 4 `Jaccard`
- Phase 8B remains partial by design for this pass:
  - curated trial set active: `5/40`
  - permission-aware skill suggest/load controls active

---

## Key Decisions

| Decision                      | Choice                                 | Details                |
| ----------------------------- | -------------------------------------- | ---------------------- |
| DI Container                  | Yes (simple)                           | → KNOWLEDGE.md Part FB |
| Config Schema                 | Zod validated                          | → KNOWLEDGE.md Part FC |
| Workflow Mode (fresh product) | Dynamic (default)                      | → KNOWLEDGE.md Part M6 |
| Cache Strategy                | 24h TTL (default)                      | → KNOWLEDGE.md Part M7 |
| Deep Mode Threshold           | 15+ files OR 4+ patterns               | → KNOWLEDGE.md Part M8 |
| Index Type                    | Ripgrep → Tree-sitter → BM25 → Jaccard | → KNOWLEDGE.md Part C  |
| Memory Scopes                 | 4 (session/user/shared/private)        | → KNOWLEDGE.md Part B  |
| Memory Tiers                  | 3 (hot/warm/cold)                      | → KNOWLEDGE.md Part B  |

---

## Testing Strategy

→ See: [KNOWLEDGE.md Part Z12](./KNOWLEDGE.md#z12-testing-strategy)

### Test Pyramid

| Level       | Count  | Target              |
| ----------- | ------ | ------------------- |
| Unit        | 60-80% | Per-module coverage |
| Integration | 20-40  | Module boundaries   |
| E2E         | 5-10   | Critical user paths |

### Test Commands

```bash
pnpm test           # Unit + Integration
pnpm test:watch     # Watch mode
pnpm test:coverage  # Coverage report
pnpm test:e2e       # E2E tests only
```

### Build Enforcement

```bash
pnpm build          # Runs: build:check → build:compile → build:assets
pnpm build:check    # Runs: lint + docs:check
pnpm build:compile  # Runs: tsc
pnpm build:assets   # Copies runtime JSON assets to dist
pnpm docs:check     # Verifies required architecture docs exist
```

---

## Reference Projects

| Source           | Key Feature            | Docs                  |
| ---------------- | ---------------------- | --------------------- |
| knowledgebase    | SQLite + FTS5, memory  | → KNOWLEDGE.md Part L |
| rank_bm25-master | BM25, Jaccard          | → KNOWLEDGE.md Part L |
| My-Jogyo-main    | Trust Score, Two-Gate  | → KNOWLEDGE.md Part L |
| claude-vibe-main | Hooks, safety patterns | → KNOWLEDGE.md Part L |
| aura-frog        | 9-Phase TDD            | → KNOWLEDGE.md Part L |
| fuska            | 3-reviewer panel       | → KNOWLEDGE.md Part L |

---

> **Single Source of Truth**: [KNOWLEDGE.md](./KNOWLEDGE.md) - Version 0.0.1
> **Execution Tracker**: [BUILD.md](./BUILD.md) - Version 0.0.1
