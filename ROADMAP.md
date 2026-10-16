# ROADMAP.md

> **agent-p Implementation Roadmap (TypeScript)**
> Version: **0.0.1** | Last Updated: 2026-03-05

> **Single Source of Truth**: [KNOWLEDGE.md](./KNOWLEDGE.md) - Version 0.0.1

---

## Overview

This roadmap outlines the evolution of **agent-p** (TypeScript version) based on:
- Analysis of reference projects (qmd-main, knowledgebase, AGENTS.md, etc.)
- Dual-platform support (OpenCode + Claude Code)
- Four-stage search pipeline (Ripgrep → Tree-sitter → BM25 → Jaccard)
- Tiered memory system (hot/warm/cold)

---

## Version History

| Version | Date | Theme | Status |
|---------|------|-------|--------|
| **1.0.0** | 2026-03-04 | Initial TypeScript implementation | 📋 Planned |
| 0.0.5 | 2026-03-02 | Legacy Python version | ✅ Complete |

---

# v1.0.0: agent-p (TypeScript)

## Target: 2026-03-XX

### Features

| Feature | Description | Priority |
|---------|-------------|----------|
| Project Foundation | package.json, tsconfig.json, CLI | HIGH |
| Memory Module | SQLite + FTS5, hot/warm/cold tiers | HIGH |
| Search Module | Ripgrep → BM25 → Jaccard | HIGH |
| Skills System | skills.json, auto-activation | HIGH |
| 5 Subagents | scout, builder, tester, reviewer, verifier | HIGH |
| Platform Hooks | SessionStart, PreToolUse, PostToolUse, Stop, Notification | MEDIUM |
| 40 Domain Skills | Python skills by category | MEDIUM |

### Architecture

```
agent-p/
├── src/
│   ├── cli.ts
│   ├── memory/          # Tiered storage
│   ├── search/          # 3-stage pipeline
│   ├── skills/          # skills.json
│   ├── agents/          # 6 agents
│   └── hooks/           # 5 hooks
├── skills/              # 40 SKILL.md
├── .claude/             # Claude Code config
├── .opencode/           # OpenCode config
└── test/                # Vitest
```

### Tech Stack

→ See: [BUILD.md Tech Stack](./BUILD.md#tech-stack)

---

# v0.0.5: Legacy Python Version (Complete)

### Released: 2026-03-02

See [ROADMAP.md (Legacy)](./ROADMAP.md) for full details on the Python version features.
- Workflow phases: initialized → planning → executing → reviewing → testing → completing
- Artifacts storage and decisions tracking
- Checkpoints with state snapshots
- Resume from any checkpoint

### Progressive Disclosure
- Tier 1 (Metadata): <100 tokens - Always loaded
- Tier 2 (Instructions): ~500 tokens - Skill activated
- Tier 3 (Resources): ~1000 tokens - On demand
- ~80% token reduction for simple tasks

---

> **Note**: Legacy Python roadmap details have been moved to [ROADMAP.md (Legacy)](./ROADMAP.md)
> The Tiered Memory + Decay features are now included in agent-p v1.0.0
```sql
CREATE TABLE workflow_states (
    id TEXT PRIMARY KEY,
    run_id TEXT NOT NULL,
    phase TEXT NOT NULL,
    artifacts TEXT,  -- JSON
    decisions TEXT,  -- JSON
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE checkpoints (
    id TEXT PRIMARY KEY,
    workflow_id TEXT NOT NULL,
    stage_name TEXT NOT NULL,
    state_snapshot TEXT,  -- JSON
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (workflow_id) REFERENCES workflow_states(id)
);
```

### Files to Create
- `core/memory/scopes/workflow.py` - WorkflowState class
- `core/memory/storage/schemas.py` - Add workflow tables

### Files to Modify
- `core/memory/manager.py` - Add workflow state methods

---

# v1.0.1: Quality Gates + Verification

## Target: TBD

### Description
Implement quality gates, verification systems, and trust scoring.

### Features
| Feature | Description | Priority |
|---------|-------------|----------|
| Approval Gates | Multi-step approval for sensitive operations | HIGH |
| Trust Score System | Rate task completion confidence | MEDIUM |
| Adversarial Verification | Self-review before completion | HIGH |

### Memory Decay Configuration
```yaml
# config/memory-decay.yaml
base_half_life_days: 180
weights:
  semantic: 0.60
  recency: 0.25
  importance: 0.15
thresholds:
  dormant_after_days: 90
  archive_after_days: 180
  expire_after_days: 360
```

### Importance Levels
| Level | Score | Description |
|-------|-------|-------------|
| TRIVIAL | 1 | Temp notes, quick reminders |
| LOW | 2 | Minor preferences, casual context |
| MODERATE | 3 | Standard working memory |
| HIGH | 4 | Key decisions, important context |
| CORE | 5 | Critical knowledge, never expires |

### Stability Levels
| Level | Score | Description |
|-------|-------|-------------|
| VOLATILE | 1 | Changes frequently |
| LOW | 2 | Occasional updates |
| MODERATE | 3 | Regular updates |
| HIGH | 4 | Stable, rarely changes |
| PERMANENT | 5 | Immutable knowledge |

### Files to Create
- `config/memory-decay.yaml`
- `src/memory/decay.ts` - Decay scoring engine

### Files to Modify
- `src/memory/store.ts` - Add importance/stability fields

---

# v1.1.0: Enhanced Search

## Target: TBD

### Features
| Feature | Description | Priority |
|---------|-------------|----------|
| Query Expansion | Synonym expansion for better recall | MEDIUM |
| BM25 Tuning | Parameter optimization | LOW |
| Caching | Result caching for repeated queries | MEDIUM |

---

# v1.2.0: Platform Integration

## Target: TBD

### Features
| Feature | Description | Priority |
|---------|-------------|----------|
| Claude Code Hooks | Full hook support | HIGH |
| OpenCode Hooks | Expanded hook support | MEDIUM |
| Custom Commands | Platform-specific commands | MEDIUM |

---

# v2.0.0: Production Release

## Target: TBD

### Features
| Feature | Description | Priority |
|---------|-------------|----------|
| Full Test Coverage | >90% coverage | HIGH |
| Documentation | Complete API docs | HIGH |
| Performance Benchmarks | Response time targets | MEDIUM |
| Error Handling | Comprehensive error handling | HIGH |

---

> **Single Source of Truth**: [KNOWLEDGE.md](./KNOWLEDGE.md) - Version 2.9.0
> **Build Tracker**: [BUILD.md](./BUILD.md)
> **Master Plan**: [PLAN.md](./PLAN.md)
