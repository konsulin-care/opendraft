# ADR 030: CLI Release Pipeline

**Status:** Accepted  
**Date:** 2026-12-11  
**Depends on:** [ADR-017](017-tooling-environment.md), [ADR-026](026-runtime-validation-and-protocol-distribution.md)  
**Related:** [ADR-029](029-showcase-storybook-and-demo.md)

## Context

The `@konsulin/opendraft` CLI is the project validation gate: it validates a
workspace against the protocol revision pinned in `opendraft.yml`. It is
published to npm as a separate artifact from the web app and the container
image, and it carries its own version.

Two failure modes have to stay closed:

1. the npm tarball ships a stale bundle because `dist/` was built earlier from
   different source, so the published CLI does not match the tagged commit;
2. the release path moves to CI before its preconditions hold, and a publish
   silently fails or publishes from the wrong repository.

The engineer keeps the version bump and the publish manual for now. This ADR
records the decision still standing after the CLI hardening work: manual
publish today, **trusted publishing as the target CI path**.

## Decision

### Manual release now

- The CLI version lives only in `packages/cli/package.json` and is independent
  of the protocol revision and the web app version.
- A release bumps that version by hand and publishes with `mise run publish`.
  The task runs the smoke test against the packed tarball and then publishes.
- Tags use the `cli-v` namespace (for example `cli-v0.0.4`) so they do not
  collide with the `vX.Y.Z` protocol and image release tags.
- No version-bump workflow and no publish workflow is added. Publishing is a
  human action with an authenticated npm session.

The step-by-step procedure is in
[WORKFLOW.md](../agents/WORKFLOW.md#cli-release).

### Trusted publishing as the target CI path

Trusted publishing (OIDC between GitHub Actions and npm) is the intended way to
publish the CLI from CI once its preconditions are met. It removes long-lived
npm tokens from the repository, but it constrains the environment:

- **npm CLI 11.5.1+ and Node 22.14+** are required in the publishing job.
  Older tool versions cannot negotiate the trusted-publishing exchange.
- **GitHub-hosted runners only.** Self-hosted or local runners do not provide
  the OIDC identity that npm expects.
- **The trust policy pins the publisher:** org/user, repository and the exact
  workflow filename, including the `.yml` extension. A workflow renamed to
  `.yaml` or moved to another path will not match the policy.
- **A new configuration expires** unless its first successful publish happens
  within two days of creation. Do not create the trust policy long before the
  first release run.
- **Configurations created after September 2026 default to stage-publish only.**
  A later `npm publish` must be explicitly allowed in the configuration, or the
  release job publishes to the staging area only and never reaches `latest`.
- **`repository.url` in `packages/cli/package.json` must match the GitHub
  repository.** npm rejects a trusted publish whose provenance does not match
  the configured repository.

Until all of these hold, the manual procedure stays in force.

### Prepack builds the bundle

`packages/cli/package.json` defines `prepack` as `pnpm run build &&
pnpm run copy-docs`. npm runs `prepack` on both `npm publish` and `pnpm
publish`, immediately before the tarball is packed, so the bundle is always
rebuilt from the current working tree. That is the guard against a stale
`dist/`: a committed or leftover build can never be published as-is, because
the publish itself regenerates `dist/` and the copied docs.

The `smoke-cli` task adds a second guard by installing and running the packed
tarball before any upload.

## Consequences

- A release stays a deliberate human action until the trusted-publishing setup
  is proven; there is no accidental publish on tag push.
- Moving to CI is a configuration change plus a workflow file, not a change to
  the release semantics: the same `prepack` build and the same smoke test apply.
- The workflow filename becomes part of the trust contract. Renaming the file
  requires updating the npm trust policy in the same change.
- The `cli-v` namespace keeps CLI tags distinguishable from protocol and image
  releases in the repository history.

## Verification

- `docs/agents/WORKFLOW.md` documents the manual bump, `mise run publish` and
  the `cli-v` tag namespace, and states the CLI version is independent.
- The `prepack` script in `packages/cli/package.json` rebuilds the bundle, and
  `packages/cli/scripts/smoke.sh` exercises the packed tarball.
