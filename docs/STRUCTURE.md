# OpenDraft Directory Layout

## Overview

OpenDraft uses a monorepo structure containing the application, shared packages, protocol definitions, and documentation.

## Directory Tree

```text
opendraft/
├── apps/                    # Applications
│   ├── web/                 # PWA client (TypeScript)
│   │   ├── .storybook/      # Storybook 9 config (main.ts, preview.ts)
│   │   └── src/
│   │       ├── demo/        # In-browser demo: boot, storage namespace, scenarios
│   │       └── gitstub/     # BFF/public-GitHub REST fakes
│   └── bff/                 # Go BFF (same-origin server)
│
├── packages/                # Shared libraries
│   ├── editor/              # Manuscript editing
│   ├── git/                 # Browser-side Git
│   │   └── src/gitstub/     # Git smart-HTTP v1 server over isomorphic-git bare repos
│   ├── github/              # GitHub API integration
│   ├── metadata/            # YAML metadata handling
│   ├── references/          # BibTeX management
│   ├── rdf/                 # RDF/Turtle generation
│   └── quarto/              # Quarto Markdown processing
│
├── protocol/                # OpenDraft protocol (normative)
│   ├── opendraft.ttl        # RDF vocabulary
│   ├── article.shacl.ttl   # Article validation shapes
│   ├── registry.shacl.ttl  # Registry validation shapes
│   ├── registry.ttl         # Registry vocabulary
│   └── examples/            # Protocol examples
│
├── manuscripts/             # OpenDraft's own manuscripts
│   └── distributed-scientific-publication/
│
├── templates/               # Manuscript templates
│   └── manuscript/
│
├── tests/                   # Test suites
│   └── conformance/         # Protocol conformance tests
│
├── docs/                    # Documentation
│   ├── STRUCTURE.md         # This file
│   ├── ADR/                 # Architecture Decision Records
│   └── agents/              # AI agent documentation
│
├── AGENTS.md                # AI agent entry point
├── README.md                # Human entry point
├── PROPOSAL.md              # Product Requirements Document
└── TASKS.md                 # Implementation tasks
```

## Directory Purposes

### apps/

Contains runnable applications. The web app is a TypeScript PWA. The BFF is a lightweight, same-origin Go server that handles GitHub authentication, the sealed-cookie session, repository creation, pull requests, forks, the sign-in-only git transport relay and static hosting of the built web app. Without GitHub App credentials it runs anonymously as a local, read-only reader server.

### packages/

Contains shared libraries used by apps. Each package is independently importable. Packages do not depend on apps.

`packages/git/src/gitstub/` holds the transport-neutral git smart-HTTP v1 server
used by the demo: upload-pack, receive-pack, info/refs, compare and merge over
isomorphic-git bare repositories.

### Showcase directories

`apps/web/.storybook/` configures Storybook 9 (`@storybook/react-vite`). Stories
live next to their component as `*.stories.tsx`; the static catalog is built to
`apps/web/dist/@storybook` and served at `/@storybook`.

`apps/web/src/demo/` holds the in-browser demo mounted at `/@demo`: scenario boot,
the `od-demo-<scenarioId>-` storage namespace, the fetch interceptor, the
navigation adapter and the scenario fixtures in `scenarios/`.

`apps/web/src/gitstub/` holds the BFF and public-GitHub REST fakes that answer the
intercepted requests, mirroring the Go handlers in `apps/bff/internal/httpapi/`.

Both showcases are on by default and can be dropped with `VITE_SHOWCASE=off`; see
[ADR-029](ADR/029-showcase-storybook-and-demo.md).

### protocol/

Contains normative RDF artifacts that define the OpenDraft protocol. These files are versioned by Git commit SHA. Do not edit without understanding RDF and SHACL.

### manuscripts/

Contains OpenDraft's own explanatory manuscripts. The protocol self-documents here.

### templates/

Contains manuscript templates for new projects.

### tests/

Contains conformance tests that validate protocol compliance.

### docs/ADR/

Contains Architecture Decision Records explaining why decisions were made.

### docs/agents/

Contains documentation for AI coding agents.

## Design Decisions

- Monorepo: apps, packages, and protocol evolve together.
- Protocol is normative: TTL files define the standard.
- Manuscripts are for explanation: human-readable documentation lives here.
- See ADR-001 through ADR-016 for full rationale.
