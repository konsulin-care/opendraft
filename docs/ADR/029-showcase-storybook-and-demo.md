# ADR 029: Showcase Storybook and In-Browser Demo

**Status:** Accepted  
**Date:** 2026-12-08  
**Depends on:** [ADR-002](002-client-first-architecture.md), [ADR-010](010-github-integration.md), [ADR-011](011-bff-scope.md)  
**Related:** [ADR-016](016-mvp-scope.md), [ADR-017](017-tooling-environment.md)

## Context

Preparing a change for manual QA was expensive and fragile: a reviewer hand-edited
files, opened real pull requests, forced conflicts and waited for GitHub state to
settle. The effort was repeated for every UI change, and the setup itself could
drift from what the app actually renders.

OpenDraft already keeps all git logic in the browser
([ADR-002](002-client-first-architecture.md)) and uses the BFF only for auth,
relay and static hosting ([ADR-011](011-bff-scope.md)). Two showcases can build
on that architecture and ship in the same production image:

1. a component catalog so reviewers see every UI state without a running draft;
2. a fully in-browser demo so reviewers exercise real flows against a fake
   GitHub, with no server side effects and no risk to real drafts.

Both must be available by default for the hosted instance, while self-hosters
need a way to leave them out.

## Decision

### Storybook 9 at `/@storybook`

The component catalog uses Storybook 9 with `@storybook/react-vite`:

- Stories live next to their component as `*.stories.tsx` (CSF3), for example
  `apps/web/src/reader/ReaderHeader.stories.tsx`.
- The static catalog is built with `storybook build -o dist/@storybook`
  (`pnpm --filter @opendraft/web build-storybook`) and served by the Go BFF at
  `/@storybook/`. The `vite-plugin-pwa` plugin is stripped from the Storybook
  Vite config so the catalog never emits a competing `sw.js`.
- Stories double as tests through **portable stories**. `apps/web/src/stories.test.tsx`
  composes every discovered story with `composeStories` from `@storybook/react`
  and renders it in the existing jsdom Vitest suite. Adding `@storybook/addon-vitest`
  or Playwright is explicitly out of scope for this decision.

### In-browser demo at `/@demo`

`/@demo` is served entirely by the web app; the Go BFF has **no demo endpoint**.
The only BFF change is the static serving of `/@storybook`. A demo page never
reaches the real BFF:

- `/@demo` lists the available scenarios.
- `/@demo/<scenarioId>/<inner app path>` boots one scenario and runs the normal
  app beneath that prefix.

Before any app module loads, booting a scenario installs three adapters:

- **Storage namespace.** Every IndexedDB database name and every localStorage
  key is prefixed `od-demo-<scenarioId>-`. Real drafts are never read, written
  or wiped. Restart deletes only the databases and keys under that prefix.
- **Fetch interceptor.** Same-origin `/@api/*` (including the git relay
  `/@api/git/{owner}/{repo}.git/...`) plus `https://api.github.com` and
  `https://raw.githubusercontent.com` are answered by **gitstub**. Every other
  request passes through unchanged.
- **Navigation adapter.** History and anchor navigation stay under the
  `/@demo/<id>` prefix, and login/install links open the persona switcher
  instead of leaving the demo.

### gitstub: an in-browser fake GitHub

gitstub is split in two layers:

- `packages/git/src/gitstub/` implements the git smart-HTTP protocol v1 server
  over isomorphic-git bare repositories. The handler is transport-neutral, so it
  serves upload-pack, receive-pack, info/refs, compare and merge from plain
  requests.
- `apps/web/src/gitstub/` implements the BFF and public-GitHub REST fakes. Their
  JSON mirrors the Go handlers in `apps/bff/internal/httpapi/*.go`. Drift is
  caught by testing the fakes through the **real** client functions in
  `apps/web/src/github/bff-*.ts` and `apps/web/src/reader/github-*.ts`, passing
  the gitstub fetch as `fetchFn`.

gitstub state (pulls, personas, active persona) is persisted as JSON in its
LightningFS, opened as `new LightningFS('gitstub')`. The storage namespace
prefixes that filesystem, so a reload keeps demo state inside the scenario and
never touches real data.

### Personas and scenarios

Personas are `demo-maintainer` (admin), `demo-contributor` (write) and
`demo-outsider` (read; must fork). Scenario repositories live under the owner
`demo-lab`.

Scenarios are pre-arranged; there is no live control panel. Twelve scenarios
ship: `reader-public`, `reader-compare`, `reader-tag`, `contributor-submit`,
`outsider-fork`, `revision-needed`, `update-conflict`, `maintainer-round`,
`approve-merge`, `merge-head-moved`, `merge-not-mergeable`, `version-tag`.

### Showcase build flag

`VITE_SHOWCASE` controls both showcases and defaults to **on**:

| Value | Effect |
|-------|--------|
| unset or any value except `off` | Storybook is built and `/@demo` is served |
| `off` | Storybook is not built; `/@demo` renders a not-found notice |

The root `Dockerfile` defaults `ARG VITE_SHOWCASE=on`, so the production image
carries both showcases. Self-hosters build with `VITE_SHOWCASE=off`.

## Alternatives Rejected

- **Separate demo deployment.** A second host, image and URL set adds
  infrastructure and lets the demo diverge from what production serves. Shipping
  the demo in the same image keeps them identical.
- **gitstub inside the BFF with `git http-backend`.** The runtime image is
  distroless and intentionally carries no git binary; adding git to run demo
  requests would break that property and reintroduce server-side git logic that
  [ADR-002](002-client-first-architecture.md) deliberately avoids.
- **MSW for intercepting GitHub.** MSW installs a service worker, which clashes
  with the PWA service worker already registered by `vite-plugin-pwa`. A plain
  fetch wrapper avoids the clash and keeps demo boot deterministic.
- **Ladle instead of Storybook.** Ladle was lighter but has slower upkeep and no
  documentation pages; Storybook's docs addon is needed for the component
  catalog.

## Deferred: Playwright Policy

Playwright is **not** added now. When it is introduced, the policy is:

- **Pull requests** that touch `apps/web` or any web-facing package run
  Storybook visual snapshot tests.
- **Full-flow e2e** runs weekly, on `workflow_dispatch`, and on PRs labelled
  `e2e`.
- **Baselines** are generated and compared inside the official Playwright
  Docker image, so snapshots are stable across machines.

Until then, portable stories in the jsdom suite are the component-level test
guarantee, and the demo scenarios cover the end-to-end flows manually.

## Consequences

- Reviewers exercise UI states and complete flows without editing files, opening
  PRs or forcing conflicts.
- The image grows by the static Storybook catalog and the demo chunks; the
  bundle budget tracks the demo route.
- Demo state is isolated per scenario and survives reloads without ever touching
  real drafts.
- The REST fakes must track the Go handlers; testing through the real client
  functions keeps both honest.
- A self-hoster can drop both showcases with a single build flag.
