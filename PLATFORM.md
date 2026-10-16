# PLATFORM.md — Agent-p Platform Support

> **Purpose:** Document platform-specific features, limitations, and differences between Claude Code and OpenCode.
> **Version:** 1.0.0 | Created: 2026-03-04

---

## Overview

Agent-p is designed to work on both **Claude Code** and **OpenCode** platforms. While the core functionality is shared across languages, there are platform-specific differences in:

- Tool names
- Agent file locations
- Hook availability
- Command syntax

This document outlines these differences and how agent-p handles them.

---

## Platform Comparison

| Feature | Claude Code | OpenCode |
|---------|-------------|----------|
| **Entry Point** | `CLAUDE.md` | `AGENTS.md` |
| **Agent Location** | `.claude/agents/` | `.opencode/agent/` |
| **Command Location** | `.claude/commands/` | `.opencode/commands/` |
| **Skill Location** | `.claude/skills/` | `.opencode/skills/` |
| **Config File** | N/A | `.opencode/opencode.json` |
| **Tool Names** | `Read`, `Write`, `Edit`, `Bash`, `Grep`, `Glob` | `read`, `write`, `edit`, `bash`, `webfetch` |
| **Hook Support** | Full (`pre-tool-use`, `post-tool-use`, `stop-quality-gate`, etc.) | Limited |
| **Agent Invocation** | `/command` or direct mention | `@agent` mention |

---

## Tool Name Mapping

Agent-p abstracts tool names so skills work on both platforms. The abstraction layer handles name translation:

| Concept | Claude Code | OpenCode | Abstract |
|---------|-------------|----------|----------|
| Read file | `Read` | `read` | `file_read` |
| Write file | `Write` | `write` | `file_write` |
| Edit file | `Edit` | N/A | `file_edit` |
| Run command | `Bash` | `bash` | `shell_exec` |
| Search content | `Grep` | N/A | `search_content` |
| Find files | `Glob` | N/A | `find_files` |
| Web fetch | N/A | `webfetch` | `web_fetch` |

**Note:** Claude Code has more built-in tools. For OpenCode, some operations may require shell commands.

---

## File Location Strategy

### Dual-Platform Files

> **Planned, not implemented (corrected in 0.1.0).** These files do not exist yet, and nothing installs them.

Due to packaging considerations, agent-p will duplicate files rather than use symlinks:

```
agent-p/
├── .claude/                    # Claude Code
│   ├── agents/
│   │   ├── expert.md
│   │   ├── builder.md
│   │   ├── tester.md
│   │   ├── reviewer.md
│   │   └── scout.md
│   ├── commands/
│   │   ├── design.md
│   │   ├── develop.md
│   │   └── deliver.md
│   └── skills/
│       └── ...
│
├── .opencode/                  # OpenCode (DUPLICATED)
│   ├── agent/                  # Note: singular "agent"
│   │   ├── expert.md
│   │   ├── builder.md
│   │   ├── tester.md
│   │   ├── reviewer.md
│   │   └── scout.md
│   ├── commands/
│   │   ├── design.md
│   │   ├── develop.md
│   │   └── deliver.md
│   └── skills/
│       └── ...
│
├── AGENTS.md                   # OpenCode entry
├── CLAUDE.md                   # Claude Code entry
```

---

## Hook Support

### Claude Code Hooks (Planned)

> **Corrected in 0.1.0.** agent-p translates hook input and output (`src/hooks/translators/claude.ts`), but it is not registered in a host.

Claude Code provides rich hook system:

| Hook | Description | Supported |
|------|-------------|-----------|
| `pre-tool-use` | Before tool execution | Translator only |
| `post-tool-use` | After tool execution | Translator only |
| `stop-quality-gate` | On quality gate failure | Translator only |
| `notification` | System notifications | Translator only |
| `agent-started` | When sub-agent starts | ❌ Planned |
| `agent-finished` | When sub-agent completes | ❌ Planned |

### OpenCode Hooks (Limited)

OpenCode has minimal hook support:

| Hook | Description | Supported |
|------|-------------|-----------|
| `pre-tool-use` | Before tool execution | ⚠️ Limited |
| `post-tool-use` | After tool execution | ⚠️ Limited |

**Workaround:** For features requiring hooks not available in OpenCode:
1. Document limitation in skill/agent definitions
2. Use polling/periodic checks instead of hooks
3. Implement fallback behaviors

---

## Platform-Specific Features

### Claude Code Unique Features

| Feature | Description | Notes |
|---------|-------------|-------|
| **Slash Commands** | `/design`, `/develop`, `/deliver` | Full support |
| **Quality Gates** | Automatic quality checks | Built-in |
| **Agent Selection** | Automatic sub-agent routing | Via tools |
| **Resource Management** | Automatic token/context management | Built-in |

### OpenCode Unique Features

| Feature | Description | Notes |
|---------|-------------|-------|
| **@Mention** | `@expert` to invoke | Uses agent mention |
| **Web UI** | Browser-based interface | Better for visual tasks |
| **File Watching** | Automatic file change detection | Via config |

---

## Best Practices by Platform

### For Claude Code

1. **Use full tool names** in agent definitions (`Read`, `Write`, `Edit`)
2. **Leverage hooks** for complex workflows
3. **Use slash commands** for common operations
4. **Quality gates** for automated checks

### For OpenCode

1. **Keep tool usage simple** - prefer `bash` for complex operations
2. **Use `@agent` mentions** to invoke specific agents
3. **Fallback for hooks** - implement polling where hooks unavailable
4. **Test in both** - verify skills work on both platforms

---

## Skill/Agent Format (Language Agnostic)

Agent-p uses **YAML frontmatter + Markdown body** for skill and agent definitions. This format is:

- **Language-agnostic** - Can represent any programming language
- **Portable** - Easy to convert to other formats
- **Extensible** - Add new fields without breaking parsers

### Agent Definition Format

```yaml
---
name: expert
description: >
  Expert Agent orchestrator
tools: Read, Write, Edit, Bash, Grep, Glob
model: sonnet
maxTurns: 30
---

# Agent instructions in Markdown
```

### Skill Definition Format

```yaml
---
name: python-fastapi
version: 1.0.0
description: FastAPI development patterns
keywords:
  - fastapi
  - api
  - web
  - rest
file_patterns:
  - "**/main.py"
  - "**/api.py"
priority: 10
---

# Skill content in Markdown
```

### Extending for Other Languages

To add JavaScript, Go, or other language support:

1. Create new agent (e.g., `js-expert`, `go-expert`)
2. Add language-specific skills (e.g., `js-typescript`, `go-gin`)
3. Update tool mappings for platform compatibility

The format remains the same - only the content changes.

---

## Limitations

### Not All Features Work Equally

| Feature | Claude Code | OpenCode |
|---------|-------------|----------|
| Automatic quality gates | ✅ Full | ❌ Manual |
| Pre-tool validation | ✅ Hooks | ⚠️ Limited |
| Context summarization | ✅ Automatic | ⚠️ Manual |
| Multi-agent coordination | ✅ Built-in | ⚠️ Via prompts |

### What Doesn't Work

1. **Claude Code-specific tools** - Some tools like `Task` are Claude-only
2. **Complex hook chains** - OpenCode can't chain multiple hooks
3. **Quality gate automation** - Must implement manually in OpenCode

---

## Troubleshooting

### Platform Detection

```python
# core/platform detection
import os

def get_platform() -> str:
    """Detect which platform is running."""
    if os.path.exists(".claude/settings.json"):
        return "claude"
    elif os.path.exists(".opencode/opencode.json"):
        return "opencode"
    return "unknown"
```

### Fallback Strategies

| Feature | Claude Code | OpenCode Fallback |
|---------|-------------|-------------------|
| Quality gates | Automatic | Add to workflow step |
| Pre-tool validation | Hook | Add to tool wrapper |
| Context pruning | Automatic | Add to agent prompt |

---

## References

- [Claude Code Documentation](https://docs.anthropic.com/en/docs/claude-code)
- [OpenCode Documentation](https://opencode.ai/docs)

---

*This document should be updated as platform features evolve.*
