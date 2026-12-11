# ADR 028: Review Sessions in the Repository

**Status:** Accepted  
**Date:** 2026-11-27  
**Depends on:** [ADR-001](001-guiding-principle.md), [ADR-010](010-github-integration.md)  
**Related:** [ADR-016](016-mvp-scope.md), [ADR-020](020-milkdown-editor-adoption.md), [ADR-023](023-block-editor-section-identity.md)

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
may be added, never edited or removed; an edit (`revise`) or retraction is a new
response item targeting the original.

```yaml
schema: opendraft/review@1
from: Prof. Siti             # optional display name when feedback was transcribed
base: <40-hex sha>          # default base for items
summary: |                  # optional markdown
verdict: approve            # optional: approve | changes-requested | comment
request:                    # optional; starts a review round
  reviewers: [budi, Siti]   # optional: @login or plain display name
  due: 2026-12-05           # optional YYYY-MM-DD
  message: "…"              # optional markdown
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
  - id: siti-2p9a           # optional reply id, same <login>-<base36> pattern
    re: budi-7k2f           # thread id or reply id
    comment: "…"            # a response needs at least one of comment | decision | revise
    decision: addressed     # optional; see decisions below
    revise:                 # optional; author-only edit of the targeted item
      comment: "…"          # replacement comment
      replace: "…"          # replacement suggested text
    retracted: true         # optional; author-only retraction flag
    commit: <sha>           # commit that applied an accepted or addressed suggestion
    at: 2026-11-28T09:00:00Z
```

The serialized key order is `schema`, `from`, `base`, `summary`, `verdict`,
`request`, `items`. `from`, `verdict` and `request` are optional and appear only
when set. Every
response item (`re:`) gains optional `id` (the same `<login>-<base36>` pattern as
thread ids) and optional `revise: { comment?, replace? }` (`minProperties: 1`,
`additionalProperties: false`). A response must carry at least one of `comment`,
`decision` or `revise`, and `re` may reference a thread id **or** a reply id.

Decision values: `accepted | rejected | resolved | reopened | withdrawn |
addressed | retracted`. `REVIEW_DECISIONS` is a readonly tuple in `session-io.ts`
from which `ReviewDecision` is derived.

Anchor levels:

- **text** — `file` + `start` + `end` + `exact` + `prefix` + `suffix`
- **block** — `file` only
- **manuscript** — no anchor fields

All offsets are Unicode **code points** (W3C TextQuoteSelector semantics),
measured in the raw `.qmd` text of `file` at `base`.

### Identity and storage

Authors are identified by their login. A session-level `from: <name>` marks a
session whose feedback was **transcribed** by the mentee for a supervisor or
committee member without a GitHub account; the session's verdict is attributed
to `from`, while author-based rules still act on the session's login.
`request.reviewers` entries are either `@login` (a GitHub user) or a plain
display name. Anonymous authors use the reserved handle `_local`; the underscore
is invalid in GitHub logins, so a local handle can never collide with a real
account. Per project kind:

| Project | Author | `canPush` | `base` |
| --- | --- | --- | --- |
| Local workspace | `_local` | always true | 40 zeros (zero-sha) |
| GitHub draft | `session.login` | upstream `permissions.push` | `source.syncedSha` |

Review drafts are scoped by repository or project, keyed
`review-draft:<scope>:<manuscriptDir>`. Local projects keep the draft inside the
workspace at `<manuscriptDir>/_review/.draft.json`, which is never committed and
never leaves the machine; GitHub projects keep it in browser `localStorage`.

On the first publish of a local draft the session is **promoted**: every
`_local-` item id becomes a `<login>-` id, the session base becomes the first
commit sha (the zero-sha base is replaced), and the session file is committed in
a second commit next to the text commit. Promotion happens exactly once; a draft
that is already published is never re-based.

### Lifecycle

A **session** moves from `draft` (local, mutable) to `sent` on Save. The session
then closes; the next action starts a new file. Once sent, the file lives on
`main`.

In the editor the author owns the draft, so there is no ReviewSaveBar: the
existing single header action (Save to GitHub / Submit / Send update) flushes the
review draft into `_review/<YYYYMMDD-HHmmss>-<login>.yml` in the workspace, so
sessions travel on the draft branch itself. Accepting a suggestion in the editor
applies immediately as a raw text splice without Milkdown serialization; the
block editor reloads and does not autosave. Because the text change and the
acceptance land in the same commit, such an acceptance omits `commit` (the
effective commit is the one the session file ships in).

### Causal ordering

Thread state is derived, never stored per thread: fold all items of all sessions
ordered by `at` (the UTC timestamp on the item), then by session filename, then
by item index. A reply may target a thread root or another reply (`re`), and a
decision only applies to items that causally precede it under this order. Because
each session file is one author's ordered log, two people can reply concurrently
with no coordination.

- **Comment:** `open` ↔ `resolved` (via `resolved` / `reopened`).
- **Suggestion:** `open` → `accepted` | `rejected` | `withdrawn` | `addressed`
  (final).

`withdrawn` and `addressed` are thread states. `retracted` is a flag on the
targeted item, not a thread state. Display-only states come from anchoring:
`outdated` and `orphaned`.

Policy:

- Accept and reject on someone else's suggestion require push access.
- Resolve and reopen are allowed to the thread author or anyone with push
  access.
- A suggestion author may **withdraw** their own suggestion: `withdrawn` is
  final and suggestion-only.
- A suggestion is **addressed** once a push-gated actor has changed the text;
  `addressed` is push-gated, suggestion-only and final, and may carry the
  applying `commit`.
- **Retract** is available only to the author of the targeted item (thread root
  or reply); it sets a `retracted` flag rather than a thread state.
- **Revise** is available only to the author of the targeted item; the latest
  text wins, the item is marked `edited: true`, and the previous text is kept in
  `revisions`.
- Unauthorized decisions are kept as replies without changing state, carrying
  `pending: true` when they were refused only for lack of a push grant.

### Authority: the default branch is the authority

The review data on the **default branch** is the authority. A proposal head may
carry review sessions too; those are **pending** until merged. When the reader
opens a proposal, the default-branch session files form the trusted set and every
head session whose path **and** content are not in it is treated as `pending`.
With no trusted map set (plain reader route, editor) every loaded session is
trusted.

A **push-gated decision** — accept/reject on someone else's suggestion,
`addressed`, and resolve/reopen on someone else's comment — is authorized when
the session is trusted (it is on the default branch), or when it is a `draft`
session whose actor is the viewer and the viewer can push. Author-based rules
(withdraw, retract, revise, and the author branch of resolve/reopen) are
evaluated identically in every origin. Thread state never depends on the
viewer's push access. A decision refused only for lack of a push grant in a
pending session is kept as a reply with `pending: true`.

### Mentions, bulk actions, edit and retract

Comments and summaries may mention `@<login>`. Mentions are plain markdown and
drive no notifications in this ADR (notifications are out of scope). **Bulk**
actions apply one decision (accept, reject, resolve, addressed) to a selected set
of threads in a single session append, with the same per-item authorization as a
single action. An author edits their own item through `revise` (latest text
wins, previous text kept in `revisions`) or retracts it (`retracted: true`).

### Rounds and readiness

A **round** is one **pull request**, opened by a session that carries a
`request`. A round starts at each such session, ordered by session file
timestamp (`YYYYMMDD-HHmmss`); later sessions belong to the latest round that
started at or before them. Per reviewer the latest verdict within the round
counts, and a new round resets verdicts. A session's `from` name and any plain
name in `request.reviewers` count as reviewers just like `@login` entries.
Named reviewers without an `approve`/`changes-requested` verdict are
**awaiting**. A round is **overdue** when its `due` date has passed (UTC end of
day) and someone is still awaiting.

**Readiness rule:** a round is **approvable** when no reviewer's latest verdict
is `changes-requested`. An explicit `approve` from anyone is not required;
silence is approval. **Revision needed** means at least one reviewer has an
outstanding `changes-requested` verdict. `comment` verdicts do not block.

**Approve & merge** is the corresponding author's action: it merges the round's
PR (merge commit only, as for every PR) and then creates an annotated semver tag
`vX.Y.Z` on the merge commit. No pre-releases; unsigned tags created through the
API are fine.

Semver policy for the tag:

- **major** — a journal submission stage (a new submission milestone);
- **minor** — an approved round;
- **patch** — post-approval fixes.

Session meta (`from`, `verdict`, `request`) is staged in the draft and delivered
with the next save (reader save and editor flush). The **handoff packet** is the
copy-able message produced by the request dialog: it names the round, the due
date and the reader link, so a supervisor can open the manuscript and reply over
email or WhatsApp. Transcribed replies come back as a session with `from`. The
**round response letter** is the round-scoped export described under Export; it
collapses accepted editorial suggestions, nests markdown correctly, carries
evidence links and previews in the reader.

The reader's **inbox** lists the rounds awaiting the viewer (as a named
reviewer or where their `from` name matches), newest first. Reader routes mirror
GitHub: `/<owner>/<repo>/compare/<base>...<head>`, `/<owner>/<repo>/compare/<ref>`
(default branch vs `ref`) and `/<owner>/<repo>/pull/<n>`. Refs are full 40-hex
SHAs, tag or branch names, or the literal `HEAD`; short SHAs (7–39 hex chars)
are rejected. `?since=` and `?review=` are removed with no alias. Anonymous
viewers resolve public PRs in the browser against api.github.com.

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

### Saving from the reader

Reader saves differ from editor saves because the reader has no working copy.
The reader keeps its ReviewSaveBar and saves through a **temporary shallow clone**
of the default branch, created through the relay (GitHub OAuth token, no local
checkout), which is removed after the push. Sign-in gates:

- Anonymous readers see **Sign in to save**. The draft survives the login round
trip: it is kept in `localStorage` under the same scope key until the user
returns signed in.
- Signed-in readers with push access commit to the default branch. When the push
is rejected because `main` is protected, the save goes to the upstream review
branch `od-<login>/review-<YYYYMMDD-HHmmss>` plus a PR.
- Signed-in readers without push access **fork** the repository, push
  `od-<login>/review-<ts>` to the fork and open a PR from the fork.
- If the same reviewer already has an open review PR for the manuscript, that PR
  is **reused**: the branch is force-updated and a new PR is not opened.

Reader proposals use the same plumbing: signed-in readers see
"Open proposals (n)" in the reader details panel; `?review=<n>` opens the
proposal head, overlays `_review/*.yml` from the default branch and uses the head
sha as the session base. The BFF adds the merge-base `baseSha` to proposals so
the reader can render a diff.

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
- Saving a `request` on a PR route requests GitHub reviewers for every `@login`
  entry and puts the request message (the handoff brief) in the PR body; plain
  display names are only listed.
- The corresponding author runs **Approve & merge** to merge the PR and tag the
  merge commit `vX.Y.Z` (see the semver policy under Rounds and readiness).

### Scale

Hundreds of threads must stay snappy: memoize parsed sessions by content, cache
anchors by (item id, file text hash), anchor per block lazily, use a windowed
review list, ProseMirror decorations only (never document marks), margin count
bubbles per paragraph instead of a card per thread, keyboard navigation and
optimistic local state.

The review list uses **measured-height virtualization** (`@tanstack/react-virtual`):
row heights are measured, not estimated, so an expanded card pushes the later
rows down instead of overlapping them, and the list fills the remaining sidebar
height with no border and no double scroll.

Block groups are collapsible disclosure headers. The editor's per-block collapse
state is a shared store; sidebar block groups follow the editor **one-way**, with
a local sidebar override that resets the next time the editor toggles that block.
Clicking a thread whose block is collapsed in the editor expands that block. The
"General" group keeps local state only.

### Export

The response-to-reviewers export is the **round response letter**: plain
markdown, download only, with an in-reader preview. It is **round-scoped**: the
export covers the selected round (default: the latest round, or all sessions
since the user's last export when no round exists), collapses accepted
editorial suggestions, nests markdown correctly, carries evidence links, and is
grouped per reviewer with their summary, numbered points in manuscript order
then general points, each with the quote, comment or suggested change, replies,
decision and "changed in `<short sha>`". The default selection is all sessions
since the user's last export (remembered locally per repo + manuscript); the
user can change the selection.

### Suggesting: raw-text only

Suggestions are computed against raw `.qmd` text, never against a serialized
Milkdown document. Typed markdown characters (`*`, `_`, `#`, backticks,
brackets) stay literal: the inserted text is recorded exactly as typed and is
**never escaped or re-serialized**. Mapping between editor positions and raw
offsets uses `apps/web/src/review/source-map.ts`.

A **shadow document** (a second ProseMirror document holding the suggested text)
was considered and is **rejected**: it duplicates the document model, diverges
from the file on disk, requires serialization to produce `replace`, and cannot
represent edits that cross custom node views. The raw-text splice is the only
writer; Milkdown is never asked to serialize review data. There is **no second
document**: `replace` is the literal text the user typed, never serialized.

**Live suggesting.** In Suggesting mode the suggest plugin applies typed text,
Enter, Backspace/Delete and plain-text paste to the live ProseMirror document
itself through **tagged transactions** (metadata on `suggestKey`), so text paints
in the same frame with the native caret, IME composition and native undo/redo.
Milkdown input rules never see the input, so typed markdown characters stay
literal. `filterTransaction` still refuses changes that touch a code block,
image, table, citation or math node (raising the `onBlocked` hint) and refuses
untagged document changes, but lets composition (`view.composing`) and history
undo/redo (`tr.getMeta('history$')`) transactions through.

**Tracking.** A plugin keeps a `prosemirror-changeset` ChangeSet from the file's
base document to the current document and derives decorations: inserted ranges
get an `od-suggest-ins` inline highlight; deleted base text is shown as a
non-editable struck `od-suggest-ghost` widget. The tracked changes convert to
draft items (`start`/`end`/`exact`/`prefix`/`suffix` via the existing
`captureEdit` against the base document, with `replace` the literal inserted
plain text joined with `\n\n` between paragraphs).

**No file writes while Suggesting.** The block file is never written in
Suggesting mode; the body autosave stays inert. The YAML session format and the
accept/reject semantics are unchanged: Accept splices `replace` into the raw file
as today, and Reject records the decision and drops that change from the local
document.

**Closed suggestions.** When an own suggestion is withdrawn, accepted or
rejected, the live document drops that suggestion's text again. The rebuild is a
programmatic transaction tagged on `suggestKey` (the same idiom as `applyOwn`),
because `filterTransaction` refuses untagged document changes while Suggesting.

**Draft flush.** Tracked changes flush to the review draft through
`addItem`/`updateItem`/`removeItem` **300ms after the last edit**, and
immediately on editor blur, on `visibilitychange` to hidden and on
`beforeunload`. Nothing on the keystroke path touches React or the review store.

**Load and mode switch.** Opening a block in Suggesting re-applies the viewer's
own open draft suggestions as the starting changeset. Switching to Editing
rebuilds the document from the file and shows own suggestions as the read-only
overlay. Other authors' suggestions are always the overlay
(`review-decorations.ts`).

**Suggesting v1 scope:**

- inline typing, delete, replace selection, paste of plain text;
- paragraph split (inserts `\n\n`) and paragraph join (deletes the separator);
- cross-paragraph edits inside one block file.

Edits that touch a custom node view (code block, image, table, citation, math)
or cross block-file boundaries are **refused** with a hint to use a comment
instead of a suggestion. Contiguous edits coalesce into one item. `Mod+Z` in
Suggesting mode undoes through the draft-store history, `Mod+Alt+S` toggles the
mode.

### Diff views

`@milkdown/plugin-diff` (from `@milkdown/kit` 7.23) renders read-only block
diffs with its accept and reject controls hidden. It is used in two places:
proposal heads against their merge base in the reader, and "Show my changes"
(draft action menu, plus a preview step before Submit / Send update) against
`forkBase`, a new sha recorded on the draft when the draft starts.

### UI model: non-obstructive, one header action

There is no separate review mode screen. Comments are entered from three
places:

- a **Comment** item (lucide `MessageSquarePlus`) in the Crepe selection
toolbar;
- a **gutter comment button** beside the active caret line, anchoring to the
  whole paragraph;
- a **section Comment button** in the block header, anchoring to the file only.

Count bubbles stay per paragraph. Highlights are a faint warm tint; the focused
thread is stronger, outdated threads get a dashed underline, insertion points
get a caret marker, and overlaps darken up to a cap. Disclosure is progressive
rather than modal: quiet highlights and bubbles by default, clicking a highlight
or bubble opens one ThreadPopover (card beside the text on wide screens, a
half-height bottom sheet on narrow screens), a "Comments (n)" chip opens the
full panel and a "Show comments" switch hides everything.

The mode (Editing / Suggesting) lives in one shared store. On desktop the header
draft chip becomes a **mode-only chip** (`PencilLine` for Editing,
`MessageSquareDiff` for Suggesting) whose menu holds Editing, Suggesting, Show
comments and the read-only draft status; an amber dot marks attention states
(revision needed, out of date) and a red dot a save error. On mobile the
KeyboardBar is reduced to exactly Mode (one-tap toggle), Undo, Redo and Comment;
the details panel carries the Mode and Show comments switches; a bottom
"Suggesting · Tap to stop" tag, a green caret and a green column edge signal
Suggesting. The reader shows the same chip, defaulting to Suggesting without
push access and to Commenting otherwise.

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
- Anonymous authors work without an account through `_local` and are promoted to
their login on first publish, so local-first editing never blocks review.
- The raw-text-only rule keeps suggestions faithful to the file on disk and
makes typed markdown literal, at the cost of refusing edits that touch custom
node views.
- Reader saves require a network round trip through a temporary clone; the reuse
of an open review PR keeps that cost to one branch update per reviewer.
- Co-author and colleague review of a living manuscript (withdraw, addressed,
  revise, retract, rounds, readiness and mentions) is in scope; formal peer
  review workflows remain deferred in [ADR-016](016-mvp-scope.md).
