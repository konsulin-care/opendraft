# TESTING.md — Test Suites and Conformance

## Source of Truth

All TDD workflow, test locations, and per-suite guidelines are defined in the [root AGENTS.md](../../AGENTS.md) under **Testing (TDD)**. This document provides supplementary detail on conformance test categories.

## Stories and Portable Stories

Component stories live next to their component as `*.stories.tsx` (CSF3). They
are also tests: `apps/web/src/stories.test.tsx` discovers every stories module,
composes it with `composeStories` from `@storybook/react` and renders each story
in the jsdom Vitest suite. A module that exports no story fails the smoke test.

Do not add `@storybook/addon-vitest` or Playwright; Playwright is deferred (see
[ADR-029](../ADR/029-showcase-storybook-and-demo.md)).

## gitstub Tests

The in-browser fake GitHub is tested at two layers:

- `packages/git/tests/gitstub-*.test.ts` cover the transport-neutral git smart
  HTTP handlers (`pkt-line`, `info-refs`, `upload-pack`, `receive-pack`,
  `merge`, `seed`).
- `apps/web/src/gitstub/*.test.ts` cover the BFF and public-GitHub REST fakes.
  They call the **real** client functions in `apps/web/src/github/bff-*.ts` and
  `apps/web/src/reader/github-*.ts` with the gitstub fetch as `fetchFn`, so a
  drift from the Go handlers in `apps/bff/internal/httpapi/*.go` fails a test.

Demo scenarios are fixtures under `apps/web/src/demo/scenarios/`
(`reader.ts`, `suggest.ts`, `review.ts`). Each scenario seeds a `demo-lab`
repository and runs under the storage prefix `od-demo-<scenarioId>-`, so tests
never see or touch real drafts.

## Conformance Test Categories

These apply to RDF/Turtle protocol files validated via `tests/conformance/`.

### Protocol Tests

Validate `opendraft.ttl`:
- Classes and properties exist
- Namespace is correct
- No conflicting definitions

### Article Tests

Validate `article.shacl.ttl`:
- Required fields (title, authors, abstract)
- Data types and cardinalities
- Reference integrity

### Registry Tests

Validate `registry.shacl.ttl`:
- Registry type (collection or publication)
- Required fields per type
- No mixing of collection and publication

## Adding Conformance Tests

1. Identify the conformance requirement.
2. Create fixture file (valid or invalid example) in `tests/conformance/fixtures/`.
3. Write test script asserting expected behavior.
4. Run `mise run test` to verify.

## Test Structure

```text
tests/conformance/
├── protocol/          # opendraft.ttl tests
├── article/           # article.shacl.ttl tests
├── registry/          # registry.shacl.ttl tests
└── fixtures/          # Test data
```

## References

- [AGENTS.md](../../AGENTS.md) — TDD workflow and test locations (source of truth)
- [tests/AGENTS.md](../../tests/AGENTS.md) — Test directory conventions
- [docs/ADR/016-mvp-scope.md](../ADR/016-mvp-scope.md) — What's tested
