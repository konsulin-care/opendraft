# tests/ — Agent Guide

## Purpose

Contains the test runner and conformance tests. Unit tests for Go and TypeScript are co-located with their source code (see [root AGENTS.md](../AGENTS.md) under **Testing (TDD)**).

## Test Categories

| Category | Location | Runner |
|----------|----------|--------|
| Go (BFF) | `apps/bff/*_test.go` | `go test ./...` |
| TypeScript (webapp) | `apps/web/src/**/*.test.ts(x)` | `vitest` |
| TypeScript (packages) | `packages/{name}/tests/` | `vitest` |
| Storybook smoke test | `apps/web/src/stories.test.tsx` | `vitest` (jsdom) |
| gitstub (packages/git) | `packages/git/tests/gitstub-*.test.ts` | `vitest` |
| gitstub REST fakes | `apps/web/src/gitstub/*.test.ts` | `vitest` (jsdom) |
| RDF conformance | `tests/conformance/` | `test_ttl_parse.sh` |

## Test Runner

`tests/run-tests.sh` orchestrates all suites. Invoked by `mise run test`.

Suites it runs: RDF conformance, SHACL conformance, protocol verification, Go tests (`go test ./...` in `apps/bff`), TypeScript unit tests (root `vitest.config.ts`: `packages/*/tests/` and `tests/`), and the webapp suite (`pnpm exec vitest run` in `apps/web`, which uses `apps/web/vite.config.ts` with jsdom). The webapp suite is separate because the root vitest config does not include `apps/web`.

## Stories and Portable Stories

Component stories live next to their component as `*.stories.tsx` (CSF3),
grouped under `Conflicts`, `Review`, `Reader` and `Editor`. They are also tests:
`apps/web/src/stories.test.tsx` discovers every stories module, composes it with
`composeStories` from `@storybook/react` and renders each story in the jsdom
Vitest suite. A module that exports no story fails the smoke test. Do not add
`@storybook/addon-vitest` or Playwright; Playwright is deferred (see
[ADR-029](../docs/ADR/029-showcase-storybook-and-demo.md)).

## gitstub Tests

The in-browser fake GitHub is tested at two layers:

- `packages/git/tests/gitstub-*.test.ts` cover the transport-neutral git smart
  HTTP handlers (`pkt-line`, `info-refs`, `upload-pack`, `receive-pack`,
  `merge`, `seed`).
- `apps/web/src/gitstub/*.test.ts` cover the BFF and public-GitHub REST fakes.
  They call the **real** client functions in `apps/web/src/github/bff-*.ts` and
  `apps/web/src/reader/github-*.ts` with the gitstub fetch as `fetchFn`, so a
  drift from the Go handlers in `apps/bff/internal/httpapi/*.go` fails a test.

Demo scenarios are fixtures under `apps/web/src/demo/scenarios/`.

## Conformance Tests

Protocol conformance tests validate that RDF/Turtle artifacts meet the OpenDraft specification. These live under `tests/conformance/`.

### Structure

```text
tests/conformance/
├── protocol/          # opendraft.ttl tests
├── article/           # article.shacl.ttl tests
├── registry/          # registry.shacl.ttl tests
└── fixtures/          # Test data
```

### Common Pitfalls

1. **Testing implementation instead of protocol** — test the spec, not the code.
2. **Brittle assertions** — test semantic equivalence, not exact strings.
3. **Missing edge cases** — test empty, missing, malformed inputs.
4. **Coupling to specific tools** — use abstract validation where possible.
5. **Forgetting fixtures** — test data belongs in fixtures/.

## References

- [AGENTS.md](../AGENTS.md) — TDD workflow and test locations (source of truth)
- [docs/agents/TESTING.md](../docs/agents/TESTING.md) — Conformance test categories
- [docs/ADR/016-mvp-scope.md](../docs/ADR/016-mvp-scope.md) — What's tested
