# agent-p

Multi-Agent Orchestration & Context Engineering toolkit with a custom Agentic workflow for AI related tasks, implemented in TypeScript for Claude and Opencode.

> **Note:** This package is experimental and intend to use for local-offline project-based focus in future.

`agent-p` provides a CLI runtime with:

- multi-agent orchestration (`expert`, `scout`, `builder`, `tester`, `reviewer`, `verifier`)
- deterministic quality-path execution and policy gates
- skill loading and activation with manifest + trigger-source support
- local memory/search infrastructure and telemetry/evaluation diagnostics

Current project version: `0.1.0`

## Requirements

- Node.js `>=24`
- pnpm `10.30.3` (enforced via `only-allow pnpm`)

## Quick Start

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

## CLI Surface (high-value commands)

- `config:check` - validate runtime config
- `db:check` - verify database connectivity/setup
- `skills:suggest <query>` - suggest skills for a task
- `skills:load <skillId>` - load a skill with permission checks
- `agents:scout|builder|tester|reviewer|verifier <query>` - run a specific subagent
- `agents:quality <query>` - execute quality path with trust/goal controls
- `agents:workflow [query]` - run D3 workflow planning/execution path
- `debug ...` (`agents`, `memory`, `search`, `skills`, `tokens`, `hooks`) - diagnostics and observability

Use `node bin/cli.js <command> --help` for full options.

## Test evidence and release gates

`agents:workflow --execute` can run your project's own checks and decide from the results. List them in `.agent-p/config.yaml`:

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

| Exit code | Status      | Meaning                                    |
| --------- | ----------- | ------------------------------------------ |
| 0         | `completed` | Every condition was met                    |
| 1         | `failed`    | A phase failed, or the verdict is fail     |
| 2         | `blocked`   | A condition between two phases was not met |
| 3         | `waiting_approval` | A person must decide |

### Isolation of the checks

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

## Changing code

A change is made and tested on a copy. The original project is written to only after every condition is met.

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

With `--edit` instead of `--change`, a language model is asked once. The request, settings and full answer are saved in `.agent-p/model-calls/`, without the key. They contain the text of the files named with `--files`.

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

- Use `--workflow static`. Quick mode has no review.
- The review uses fixed rules: secrets, removed or altered tests, skipped tests, no new test. It does not judge whether the code is right.

### Approval by a person

```yaml
approval:
  mode: on_risk # off (default), on_risk or always
```

The run then ends before delivery with status `waiting_approval` and exit code 3.

```bash
agent-p agents:approve <session> # shows the diff; needs a person at a terminal
agent-p agents:reject <session>
agent-p agents:workflow --resume --session <session> # tests again, then delivers
```

An approval counts for one diff and once. `on_risk` asks for changes by a model, medium review findings, deleted files, more than five files, and files that decide what runs (packages, build, pipelines, scripts). The record is a plain file: it does not stop somebody who can write to `.agent-p/`.

## Development

Primary scripts:

- `pnpm lint` - ESLint checks for `src/` and `test/`
- `pnpm typecheck` - TypeScript no-emit checks
- `pnpm test` - unit/integration tests
- `pnpm test:e2e` - E2E lane (`vitest.e2e.config.ts`)
- `pnpm test:coverage` - coverage run
- `pnpm docs:check` - documentation consistency checks
- `pnpm docs:api` - generate API documentation via TypeDoc
- `pnpm build` - lint + docs check + compile + asset copy
- `pnpm verify:phase9` - full hard gate sequence

Recommended validation before PR:

```bash
pnpm verify:phase9
```

## Project Info in short

Key paths:

- `src/` - runtime source (CLI, agents, skills, memory, search, hooks, telemetry)
- `test/` - unit/integration/e2e tests
- `bin/` - executable wrappers and build utility scripts
- `migrations/` - database migrations (committed as source-of-truth)
- `.agent-p/` - local runtime state and telemetry artifacts

## Notes

- `migrations/` is intentionally tracked in git; do not add it to `.gitignore`.
- If this package is published to npm later, prefer a `files` allowlist in `package.json` over `.npmignore`.

---

## License

Apache License 2.0

---

## Acknowledgments

- [OpenCode](https://github.com/anomalyco/opencode) - The amazing AI coding agent
- [Claude Code](https://claude.ai/code) - Anthropic's coding assistant
