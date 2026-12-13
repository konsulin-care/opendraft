# apps/ — Conventions

## TypeScript (web/)

```typescript
// Strict mode required
// Use import type for type-only imports
import type { Manuscript } from '@opendraft/metadata';

// No `any` — use `unknown` and narrow
function process(data: unknown) { /* ... */ }

// Max 300 lines per file
// kebab-case filenames: manuscript-editor.ts
```

## Go (bff/)

```go
// Prefer standard library
// Minimize external dependencies
// Stateless handlers
// Max 300 lines per file
```

### BFF Responsibilities

The BFF is a **narrow sign-in-only git transport relay, no git logic**, and it
is limited to:

- Authentication (GitHub App user access tokens only)
- Sealed-cookie session management
- Repository creation
- Permission checks
- Pull requests
- Forks
- Sign-in-only git transport relay (`/@api/git/{owner}/{repo}.git/...`)
- Static hosting of the web app (one image, same-origin, `/@api` and `/@assets` namespace)

Do not add generic GitHub proxying, git logic, manuscript storage, or upstream
body relaying.

## Storybook Stories

- Stories live next to the component they exercise as `*.stories.tsx`, for
  example `apps/web/src/reader/ReaderHeader.stories.tsx`.
- Use CSF3: a default meta object with `title`, `component` and optional
  `args`/`argTypes`, and one exported story object per state.
- Group titles by area: `Conflicts/...`, `Review/...`, `Reader/...`,
  `Editor/...` (for example `Editor/Header/UserMenu`).
- Stories are also tests. `apps/web/src/stories.test.tsx` composes every
  discovered module with `composeStories` from `@storybook/react` and renders
  each story in the jsdom Vitest suite. A module that exports no story fails
  the smoke test.
- Do not add `@storybook/addon-vitest` or Playwright; Playwright is deferred
  (see [ADR-029](../docs/ADR/029-showcase-storybook-and-demo.md)).

## Demo and gitstub

- `apps/web/src/demo/` owns scenario booting: the `od-demo-<scenarioId>-`
  storage namespace, the fetch interceptor and the `/@demo/<id>` navigation
  adapter. The demo never reaches the real BFF and never wipes real drafts;
  Restart deletes only keys under the scenario prefix.
- `apps/web/src/gitstub/` answers the intercepted BFF and public-GitHub
  requests. Its REST JSON must mirror the Go handlers in
  `apps/bff/internal/httpapi/*.go`. Tests in `apps/web/src/gitstub/*.test.ts`
  call the real client functions with the gitstub fetch as `fetchFn` to catch
  drift.
- The git smart-HTTP v1 server over isomorphic-git bare repositories is
  transport-neutral and lives in `packages/git/src/gitstub/`, not in the web
  app; its tests are `packages/git/tests/gitstub-*.test.ts`. gitstub state
  persists as JSON in its LightningFS (`new LightningFS('gitstub')`).

## PWA Patterns

- Use IndexedDB for all persistent storage.
- Register service workers in main.ts.
- Handle offline gracefully — show cached state.

## Colors

Colors come only from the tokens declared in the `@theme` block of
`apps/web/src/index.css`, used via Tailwind token utilities (e.g. `bg-black`,
`text-white`, `bg-red-600`) or `var(--color-*)`.

- Raw `#hex`, `rgb()`, and `rgba()` values are not allowed in source.
- Default Tailwind palette colors that are not declared as tokens are not
  allowed (the theme drops the whole default palette with `--color-*: initial`).
- The guard test `apps/web/src/color-tokens.guard.test.ts` enforces this for
  all non-test source under `apps/web/src`.

## Error Handling

- TypeScript: Result<T, E> pattern or throw with typed errors.
- Go: return errors, don't panic.
- Log errors with context, never log secrets.

## File Naming

- TypeScript: `kebab-case.ts`
- Go: `camelCase.go` (standard)
- Test files: `*.test.ts`, `*.test.tsx`, `*_test.go`
- Stories: `PascalCase.stories.tsx` next to the component
