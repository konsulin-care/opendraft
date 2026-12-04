# ADR 028: Review Sessions in the Repository

**Status:** Accepted  
**Date:** 2026-11-27  
**Depends on:** [ADR-001](001-guiding-principle.md), [ADR-010](010-github-integration.md)  
**Related:** [ADR-020](020-milkdown-editor-adoption.md), [ADR-023](023-block-editor-section-identity.md)

## Context

OpenDraft needs Docs-like review: comments, suggestions, replies, decisions and
merges. GitHub issues and pull request comments cannot hold this data: they are
outside the repository, unavailable to offline tooling and lost if the forge
disappears, which violates the guiding principle of [ADR-001](001-guiding-principle.md)
(a publication must stay usable with Git, RDF/SHACL tooling and standard HTTP
alone). GitHub PRs remain only the delivery envelope
([ADR-010](010-github-integration.md)).

Review must also survive edits: readers open an arbitrary commit, while the
working tree keeps moving. And it must scale to hundreds of threads without
slowing the editor adopted in [ADR-020](020-milkdown-editor-adoption.md) or
breaking the block identity of [ADR-023](023-block-editor-section-identity.md).

## Decision

### Data model: one session per person

Review data lives in the repository as append-only, per-person session files:

```
manuscripts/<id>/_review/<YYYYMMDD-HHmmss>-<login>.yml
```

The timestamp is UTC, the same formatter used for suggestion branches. One
session by one person is exactly one file, so **nothing in this design ever has
two people writing one file**. After a session is sent it is append-only: items
may be added, never edited or removed.

```yaml
schema: opendraft/review@1
base: <40-hex sha>          # default base for items
summary: |                  # optional markdown
items:
  - id: budi-7k2f           # <login>-<base36>, unique per manuscript
    file: blocks/_intro.qmd # optional; relative to manuscript dir
    start: 2                # optional; code points, inclusive
    end: 3                  # exclusive; start == end = insertion point
    exact: "B"              # text at [start,end) of file at base
    prefix: "…"             # <=32 code points immediately before start
    suffix: "…"             # <=32 code points immediately after end
    comment: "…"            # optional markdown
    replace: "X"            # optional; presence = suggestion
    base: <sha>             # optional per-item override
    at: 2026-11-27T10:15:00Z
  - re: budi-7k2f
    comment: "…"
    decision: accepted      # accepted | rejected | resolved | reopened
    commit: <sha>           # commit that applied an accepted suggestion
    at: 2026-11-28T09:00:00Z
```

Anchor levels:

- **text** — `file` + `start` + `end` + `exact` + `prefix` + `suffix`
- **block** — `file` only
- **manuscript** — no anchor fields

All offsets are Unicode **code points** (W3C TextQuoteSelector semantics),
measured in the raw `.qmd` text of `file` at `base`.

### Lifecycle

A **session** moves from `draft` (local, mutable) to `sent` on Save. The session
then closes; the next action starts a new file. Once sent, the file lives on
`main`.

Thread state is derived, never stored per thread: fold all items of all
sessions ordered by `at`, then session filename, then item index.

- **Comment:** `open` ↔ `resolved` (via `resolved` / `reopened`).
- **Suggestion:** `open` → `accepted` | `rejected` (final).

Display-only states come from anchoring: `outdated` and `orphaned`.

Policy:

- Accept and reject require push access.
- Resolve and reopen are allowed to the thread author or anyone with push
  access.
- A suggestion author may withdraw their own suggestion (record `rejected`).
- Unauthorized decisions are kept as replies without changing state.

### Anchoring

Anchoring is pure, uses the **current text only, never git history**, and is
shared by the editor and the reader:

1. **In-place check** — text at `[start,end)` equals `exact` and the surrounding
   text equals `prefix`/`suffix`.
2. **Search** — find all occurrences of `exact`, score by
   common-suffix(`prefix`) + common-prefix(`suffix`), tie-break by distance to
   the old start.
3. **Bracket** — find `prefix` and `suffix`; the text between them is what the
   quote became (`outdated`). Insertion points relocate this way.
4. **Bitap fuzzy match** near the expected position.
5. **Other block files** of the manuscript when the file is missing.
6. Otherwise **orphaned**.

### Save and delivery (option C)

Accept, Reject and Resolve are staged locally ("N unsaved decisions"); nothing
commits until Save. Save makes **at most two commits**:

- **A** — all accepted suggestions spliced into the raw files in one commit,
  applied at descending offsets, bypassing Milkdown. Overlapping suggestions
  block the save.
- **B** — the new session file, whose accepted responses carry `commit: <A>`.

Routing: a session travels with the text change it describes.

- A save **with text changes** goes to the user's draft branch
  `od-<login>/<slug>` plus a PR.
- A **review-only** save goes straight to the default branch for users with push
  access; otherwise (or when the push is rejected because `main` is protected)
  to a review-only branch `od-<login>/review-<YYYYMMDD-HHmmss>` plus a PR.
- Owners get **Save & publish**, which saves and then merges their own PR.

Every session file is validated on read (invalid files are skipped and
reported) and before commit: schema, semantic checks, append-only, and that the
committer owns the file.

### Pull requests and merge policy

Pull requests are merge-only:

- Merging uses **merge commits only** (`merge_method: "merge"`), guarded by the
  head SHA the user saw. **Squash and rebase merges are never used**, so the
  `base` and `commit` SHAs recorded in sessions stay reachable and anchors
  remain resolvable.
- Reviewing someone else's PR: the reader opens
  `/<owner>/<repo>/tree/<headSha>?review=<number>`; the reviewer's session goes
  to main (review-only) with `base = head sha`. A thread belongs to a proposal
  when its effective base is one of the PR's commits.
- The merge dialog warns about open threads on the proposal.

### Scale

Hundreds of threads must stay snappy: memoize parsed sessions by content, cache
anchors by (item id, file text hash), anchor per block lazily, use a windowed
review list, ProseMirror decorations only (never document marks), margin count
bubbles per paragraph instead of a card per thread, keyboard navigation and
optimistic local state.

### Export

The response-to-reviewers export is plain markdown, download only. It is
grouped per reviewer with their summary, numbered points in manuscript order
then general points, each with the quote, comment or suggested change, replies,
decision and "changed in `<short sha>`". The default selection is all sessions
since the user's last export (remembered locally per repo + manuscript); the
user can change the selection.

## Consequences

- Review data is versioned, offline-readable and preserved with the manuscript,
  satisfying [ADR-001](001-guiding-principle.md).
- Per-person files eliminate write contention and merge conflicts in review
  data; thread state is reproducible by folding.
- History-free re-anchoring keeps decisions stable across edits and across
  branches, at the cost of occasional `outdated` or `orphaned` states that must
  be surfaced in the UI.
- Merge-only PRs preserve the commit graph the anchor model depends on.
- Session files grow append-only; export and folding provide the read model.
