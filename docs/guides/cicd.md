# CI/CD Guide

This document outlines the CI/CD pipeline for the agent-p project and records key fixes and improvements.

## Pipeline Overview

The project uses GitHub Actions for CI/CD with the following jobs:
- **install** - Install dependencies
- **lint** - Run linting
- **typecheck** - TypeScript type checking
- **test** - Unit tests
- **build** - Build the project
- **db:check** - Verify SQLite database setup
- **verify:phase9** - Full validation (runs after all above)

## CI Configuration

The CI workflow is defined in `.github/workflows/ci.yml`.

## Key Fixes

### pnpm Version Mismatch

**Problem:** CI specified `version: 10` in pnpm/action-setup but package.json had `packageManager: pnpm@10.30.3`.

**Solution:** Removed `version: 10` from all pnpm/action-setup steps in ci.yml (5 occurrences).

### Build Step Missing Before SQLite Check

**Problem:** CLI failed because `dist/src/cli.js` wasn't built before the `db:check` step.

**Solution:** Added `pnpm build` step between install and db:check in phase9 job.

### esbuild Vulnerability

**Problem:** Moderate severity CVE in transitive dependency (drizzle-kit > esbuild).

**Solution:** Added esbuild override `^0.25.0` to package.json pnpm.overrides.

### macOS Path Symlink Tests Failing

**Problem:** 3 tests failed due to `/var` → `/private/var` symlink resolution difference on macOS.

**Solution:** Changed test expectations from `resolve()` to `realpathSync()` in:
- `test/unit/search-sanitization.test.ts`
- `test/unit/search-orchestration.test.ts`
- `test/unit/search-pipeline.test.ts`

## Common Issues and Solutions

| Issue | Solution |
|-------|----------|
| Lockfile mismatch after package.json changes | Run `pnpm install --no-frozen-lockfile` to regenerate lockfile |
| Node version mismatch in CI | Ensure only one Node version is specified in ci.yml |
| Tests excluded from typecheck | Use tsconfig.test.json for test files |

## Running CI Commands Locally

```bash
# Install dependencies
pnpm install

# Run linting
pnpm lint

# Type checking
pnpm typecheck

# Run tests
pnpm test

# Build the project
pnpm build

# Verify database setup
pnpm db:check

# Full validation
pnpm verify:phase9
```
