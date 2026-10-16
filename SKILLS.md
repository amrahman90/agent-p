# SKILLS.md

> **Available Skills for agent-p Development**
> Version: **0.0.1** | Last Updated: 2026-03-05

---

## Skills Inventory

| # | Skill | Purpose |
|---|-------|---------|
| 1 | `typescript-expert` | Core TypeScript development, type-level programming, performance |
| 2 | `typescript-best-practices` | Type-first development patterns, making illegal states unrepresentable |
| 3 | `typescript-advanced-types` | Complex type definitions, generics, conditional types, mapped types |
| 4 | `nodejs-backend-patterns` | CLI architecture, middleware, authentication, database integration |
| 5 | `drizzle-orm-patterns` | Database schema, CRUD operations, relations, migrations |
| 6 | `zod-validation-utilities` | Input validation schemas for API payloads, forms, config |
| 7 | `javascript-testing-patterns` | Vitest setup, unit/integration tests, mocking, TDD |
| 8 | `modern-javascript-patterns` | ES6+ features, async/await, destructuring, modules |
| 9 | `clean-architecture` | Agent system structure, DDD, hexagonal architecture |
| 10 | `typescript-security-review` | Security audit: XSS, injection, CSRF, JWT, secrets |
| 11 | `typescript-docs` | JSDoc/TypeDoc documentation generation |
| 12 | `typescript-unit-testing` | Jest setup, unit tests, mocks, DeepMocked, coverage |
| 13 | `typescript-e2e-testing` | E2E tests, Docker infrastructure, GWT pattern |

---

## Usage in BUILD.md

| Phase | Primary Skills | Secondary Skills |
|-------|----------------|------------------|
| Phase 1: Project Foundation | `typescript-expert`, `typescript-best-practices` | `zod-validation-utilities`, `javascript-testing-patterns` |
| Phase 2: Memory Module | `drizzle-orm-patterns`, `typescript-expert` | `zod-validation-utilities`, `typescript-security-review` |
| Phase 3: Search Module | `typescript-best-practices`, `modern-javascript-patterns` | `typescript-expert` |
| Phase 4: Skills System | `clean-architecture`, `typescript-advanced-types` | `typescript-best-practices` |
| Phase 5: Agents | `clean-architecture`, `typescript-advanced-types` | `typescript-best-practices`, `typescript-expert` |
| Phase 6: Quality Gates | `typescript-security-review`, `zod-validation-utilities` | `typescript-best-practices` |
| Phase 7: Hooks | `typescript-best-practices`, `zod-validation-utilities` | `typescript-security-review`, `clean-architecture` |
| Phase 8: 40 Skills | `typescript-docs`, `typescript-best-practices` | `clean-architecture` |
| Phase 9: Testing | `typescript-unit-testing`, `typescript-e2e-testing` | `javascript-testing-patterns`, `typescript-security-review` |
| Phase 10: Evaluation & Observability | `typescript-best-practices`, `typescript-expert` | `clean-architecture` |
| D3 Workflow | `clean-architecture`, `typescript-expert` | `typescript-best-practices`, `modern-javascript-patterns` |

---

> **Note**: These skills are loaded via the `skill` tool during development. See BUILD.md for phase-specific skill usage.
