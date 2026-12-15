# apps/ — Agent Guide

## Purpose

Contains the runnable applications:
- **web/**: TypeScript PWA client for manuscript authoring
- **bff/**: Go backend-for-frontend for GitHub authentication and a narrow git transport relay

## Component Boundaries

- **web/** handles all user interaction, manuscript editing, local Git, IndexedDB persistence.
- **bff/** is a narrow sign-in-only git transport relay, no git logic — it also handles auth, session, repo create, permissions, pulls, forks, and static hosting.
- Manuscript logic stays in packages/, not bff/.
- Git logic happens client-side; the BFF relay only forwards smart-HTTP requests for signed-in users.

## BFF Responsibilities

The BFF is limited to:

- Authentication (GitHub App user access tokens only)
- Sealed-cookie session management
- Repository creation
- Permission checks
- Pull requests
- Forks
- Sign-in-only git transport relay (`/@api/git/{owner}/{repo}.git/...`)
- Static hosting of the web app (one image, same-origin, `/@api` and `/@assets` namespace)

## Showcases

Two showcases ship in the production image by default and are disabled with
`VITE_SHOWCASE=off` (see [ADR-029](../docs/ADR/029-showcase-storybook-and-demo.md)):

- **Storybook** at `/@storybook` — a static Storybook 9 catalog built into
  `apps/web/dist/@storybook` and served by the BFF. Stories live next to their
  component as `*.stories.tsx` (CSF3), grouped under the `Conflicts`, `Review`,
  `Reader` and `Editor` titles. They also run as tests through portable stories
  in the smoke test `apps/web/src/stories.test.tsx`.
- **In-browser demo** at `/@demo` — scenarios running entirely in the browser,
  with no BFF endpoint. `/@demo` lists scenarios and
  `/@demo/<scenarioId>/<inner app path>` runs one.

### Web app boundaries (`web/src/demo`, `web/src/gitstub`)

- `web/src/demo/` holds scenario boot, the storage namespace, the fetch
  interceptor and the navigation adapter. Booting a scenario, before any app
  module loads, prefixes every IndexedDB name and localStorage key with
  `od-demo-<scenarioId>-`, intercepts same-origin `/@api/*` and the public
  GitHub hosts, and keeps navigation under `/@demo/<id>`. Real drafts are never
  touched and the real BFF is never reached.
- `web/src/gitstub/` holds the BFF and public-GitHub REST fakes. Their JSON must
  mirror the Go handlers in `apps/bff/internal/httpapi/*.go`. Tests live in
  `web/src/gitstub/*.test.ts` and call the real client functions
  (`github/bff-*.ts`, `reader/github-*.ts`) so drift fails a test.
- The transport-neutral git smart-HTTP server lives in
  `packages/git/src/gitstub/`, not in `web/`; its tests live in
  `packages/git/tests/gitstub-*.test.ts`.

## Common Pitfalls

1. **Don't put manuscript logic in bff/** — it only handles auth and the narrow relay.
2. **Don't add git logic to bff/** — it is a narrow sign-in-only git transport relay, not a git implementation.
3. **Don't store manuscripts server-side** — IndexedDB is the persistence layer.
4. **Don't bypass packages/** — shared logic belongs in packages/.
5. **Don't expose secrets to browser** — BFF mediates all credential flows; tokens never leave the server.
6. **Don't hardcode colors** — use the tokens in the `@theme` block of `apps/web/src/index.css` (token utilities or `var(--color-*)`), never raw hex, rgb, or rgba.

## When to Read convention.md

Read [convention.md](convention.md) when:
- Writing TypeScript in web/
- Writing Go in bff/
- Setting up PWA service workers or IndexedDB schemas
- Writing or grouping stories
- Changing the demo, gitstub or the Go handler JSON they mirror

## References

- [docs/agents/ARCHITECTURE.md](../docs/agents/ARCHITECTURE.md) — Tech stack
- [docs/agents/SECURITY.md](../docs/agents/SECURITY.md) — Auth flow
