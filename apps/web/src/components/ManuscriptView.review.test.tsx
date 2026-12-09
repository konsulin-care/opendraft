// @vitest-environment jsdom
/**
 * ManuscriptView review integration: threads loaded from the manuscript's
 * `_review` session files render in the sidebar, the comments chip counts the
 * open ones, and anonymous readers get no decision or save controls.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { MemoryWorkspace } from '@opendraft/workspace';
import { serializeSession } from '@opendraft/review';
import type { ReviewDecision, ReviewItem } from '@opendraft/review';
import type { DraftStorage } from '../review/draft-store';
import type { ReviewSaveDeps } from '../review/save-review';
import { loginUrl } from '../github/bff-client';
import { setEditorMode, setEditorShowComments } from '../review/editor-mode';
import { resetReviewSidebar } from '../review/review-sidebar-store';
import { installBlockBodyHarness, uninstallBlockBodyHarness } from '../block-editor/block-body-harness';
import { ManuscriptView } from './ManuscriptView';
import type { ManuscriptViewProps } from './ManuscriptView';

/** Manuscript directory used by every fixture. */
const DIR = 'manuscripts/reviewed';
/** Project key scoping the persisted block-editor state. */
const PROJECT = 'project-review';
/** Base commit SHA shared by fixtures. */
const BASE = 'a'.repeat(40);
/** Block every fixture thread anchors to. */
const BLOCK = 'blocks/_intro.qmd';
/** Assembly including the block the thread anchors to. */
const ARTICLE = [
  '---\nmetadata-files:\n- _author.yml\n---',
  '{{< include blocks/_intro.qmd >}}',
  '::: {#refs}\n:::',
].join('\n\n') + '\n';
/** Block text anchoring the thread fixtures. */
const INTRO = '# Introduction {#sec-intro .deo-section}\n\nHello world.\n';

/** Serialize one review session over the fixture base. */
function session(items: ReviewItem[]): string {
  return serializeSession({ schema: 'opendraft/review@1', base: BASE, items });
}
/** Build a comment thread item anchored on the quote `Hello`. */
function comment(id: string, text: string, at: string): ReviewItem {
  return { id, file: BLOCK, start: 41, end: 46, exact: 'Hello', comment: text, at };
}
/** Build a suggestion thread item anchored on the quote `Hello`. */
function suggestion(id: string, replace: string, at: string): ReviewItem {
  return { id, file: BLOCK, start: 41, end: 46, exact: 'Hello', replace, at };
}
/** Build a decision response to a thread of the same manuscript. */
function decision(re: string, verdict: ReviewDecision, at: string): ReviewItem {
  return { re, decision: verdict, at };
}

/** Session file holding one open comment thread by `sari`. */
const SESSION = session([
  comment('sari-7k2f', 'Consider tightening this sentence.', '2026-11-27T10:00:00Z'),
]);
/** Two sessions mixing open and closed threads of both kinds. */
const MIXED_SESSIONS: Readonly<Record<string, string>> = {
  [`${DIR}/_review/20261127-100000-sari.yml`]: session([
    comment('sari-open-comment', 'Still open.', '2026-11-27T10:00:00Z'),
    comment('sari-resolved-comment', 'Already resolved.', '2026-11-27T10:01:00Z'),
    decision('sari-resolved-comment', 'resolved', '2026-11-27T10:02:00Z'),
  ]),
  [`${DIR}/_review/20261127-110000-dewi.yml`]: session([
    suggestion('dewi-open-suggestion', 'Hi', '2026-11-27T11:00:00Z'),
    suggestion('dewi-rejected-suggestion', 'Howdy', '2026-11-27T11:01:00Z'),
    decision('dewi-rejected-suggestion', 'rejected', '2026-11-27T11:02:00Z'),
  ]),
};
/** Draft storage key scoped to the fixture project and manuscript. */
const DRAFT_KEY = `review-draft:${PROJECT}:${DIR}`;
/** One unsaved draft comment by the signed-in reviewer. */
const DRAFT = JSON.stringify({
  version: 1,
  items: [comment('budi-3x9a', 'Draft note.', '2026-11-27T11:00:00Z')],
  replies: [],
  decisions: [],
});

/** Draft storage over a fixed map, so the fixture controls the persisted draft. */
function fixtureStorage(entries: readonly (readonly [string, string])[] = []): DraftStorage {
  const store = new Map(entries);
  return {
    get: async (key) => store.get(key) ?? null,
    set: async (key, value) => void store.set(key, value),
    delete: async (key) => void store.delete(key),
  };
}
/** Fresh draft storage preloaded with one unsaved draft item. */
function draftStorage(): DraftStorage {
  return fixtureStorage([[DRAFT_KEY, DRAFT]]);
}

/** Render the manuscript view over a workspace holding the given review sessions. */
async function renderSessions(
  sessions: Readonly<Record<string, string>>,
  reviewLogin = 'budi',
  overrides: Partial<ManuscriptViewProps> = {},
) {
  const workspace = new MemoryWorkspace();
  await workspace.writeFile(`${DIR}/article.qmd`, ARTICLE);
  await workspace.writeFile(`${DIR}/${BLOCK}`, INTRO);
  for (const [path, content] of Object.entries(sessions)) await workspace.writeFile(path, content);
  return render(
    <ManuscriptView
      workspace={workspace}
      dir={DIR}
      projectKey={PROJECT}
      readOnly
      reviewLogin={reviewLogin}
      reviewCanPush={reviewLogin !== ''}
      {...overrides}
    />,
  );
}
/** Render the manuscript view over a workspace holding the single SESSION fixture. */
async function renderReviewed(reviewLogin = 'budi', overrides: Partial<ManuscriptViewProps> = {}) {
  return renderSessions({ [`${DIR}/_review/20261127-100000-sari.yml`]: SESSION }, reviewLogin, overrides);
}

/** Recording save dependencies backed by an in-memory file map. */
function makeSaveDeps() {
  const written = new Map<string, string>();
  const commit = vi.fn(async () => 'b'.repeat(40));
  const push = vi.fn(async () => 'ok' as const);
  const deps: ReviewSaveDeps = {
    readPrevious: async (path) => written.get(path) ?? null,
    writeFiles: async (files) => {
      for (const [path, content] of files) written.set(path, content);
    },
    commit,
    push,
    createReviewBranch: async () => undefined,
    openPullRequest: async () => undefined,
    clearDraft: async () => undefined,
  };
  return { deps, written, commit, push };
}
/** Open the review thread list through its comments chip. */
async function openReviewPanel(): Promise<void> {
  fireEvent.click(await screen.findByTestId('comments-chip'));
}
/** Wait until the editor decorations paint at least one inline highlight. */
function waitForHighlights(): Promise<void> {
  return waitFor(() => expect(document.querySelector('.od-thread')).not.toBeNull(), { timeout: 10000 });
}
/** Append a synthetic inline highlight for the fixture thread to the surface. */
function appendHighlight(host: HTMLElement, scrollIntoView?: () => void): HTMLElement {
  const mark = document.createElement('span');
  mark.className = 'od-thread';
  mark.setAttribute('data-thread-id', 'sari-7k2f');
  if (scrollIntoView) mark.scrollIntoView = scrollIntoView;
  host.appendChild(mark);
  return mark;
}
afterEach(() => {
  setEditorMode('editing');
  setEditorShowComments(true);
  resetReviewSidebar();
});
beforeEach(() => resetReviewSidebar());

describe('ManuscriptView review panel visibility', () => {
  it('hides the review panel until the comments chip opens it', async () => {
    await renderReviewed();
    const chip = await screen.findByTestId('comments-chip');
    expect(chip).toHaveTextContent('Comments (1)');
    expect(screen.queryByTestId('review-sidebar')).toBeNull();
    fireEvent.click(chip);
    expect(await screen.findByTestId('review-sidebar')).toBeInTheDocument();
    expect(await screen.findByTestId('thread-row')).toHaveAttribute('data-thread-id', 'sari-7k2f');
  });
  it('opens the review sidebar on a clicked highlight with its row marked current', async () => {
    await renderReviewed();
    const mark = appendHighlight(await screen.findByTestId('manuscript-view'));
    fireEvent.click(mark);
    expect(await screen.findByTestId('review-sidebar')).toBeInTheDocument();
    const row = await screen.findByTestId('thread-row');
    expect(row).toHaveAttribute('data-thread-id', 'sari-7k2f');
    expect(row).toHaveAttribute('aria-current', 'true');
    expect(screen.queryByTestId('thread-popover')).toBeNull();
  });
  it('scrolls the highlight of a selected thread row into view', async () => {
    await renderReviewed();
    const scrollIntoView = vi.fn();
    appendHighlight(await screen.findByTestId('manuscript-view'), scrollIntoView);
    await openReviewPanel();
    fireEvent.click(await screen.findByTestId('thread-row'));
    expect(scrollIntoView).toHaveBeenCalledWith({ block: 'center' });
  });
});

describe('ManuscriptView read-only highlights', () => {
  beforeEach(installBlockBodyHarness);
  afterEach(uninstallBlockBodyHarness);
  it('keeps the comments chip and inline highlights on a read-only surface after comments are hidden', async () => {
    setEditorShowComments(false);
    setEditorMode('suggesting');
    await renderReviewed();
    expect(await screen.findByTestId('comments-chip')).toHaveTextContent('Comments (1)');
    const surface = screen.getByTestId('manuscript-view');
    await waitFor(() => expect(surface.className).not.toContain('od-suggesting'));
    await waitForHighlights();
  }, 20000);
  it('keeps the comments chip and inline highlights after closing the review sidebar', async () => {
    await renderReviewed();
    await waitForHighlights();
    await openReviewPanel();
    expect(await screen.findByTestId('review-sidebar')).toBeInTheDocument();
    fireEvent.click(await screen.findByTestId('review-sidebar-close'));
    expect(screen.queryByTestId('review-sidebar')).toBeNull();
    expect(screen.getByTestId('comments-chip')).toHaveTextContent('Comments (1)');
    expect(document.querySelector('.od-thread')).not.toBeNull();
  }, 20000);
});

describe('ManuscriptView comments chip count', () => {
  it('counts open comments and suggestions and skips resolved and rejected threads', async () => {
    await renderSessions(MIXED_SESSIONS);
    expect(await screen.findByTestId('comments-chip')).toHaveTextContent('Comments (2)');
  });
  it('drops the count when a thread is resolved from the review panel', async () => {
    await renderReviewed('budi', { reviewStorage: fixtureStorage() });
    expect(await screen.findByTestId('comments-chip')).toHaveTextContent('Comments (1)');
    await openReviewPanel();
    fireEvent.click(within(await screen.findByTestId('thread-row')).getByTestId('thread-compact'));
    fireEvent.click(await screen.findByRole('button', { name: 'Resolve' }));
    await waitFor(() => expect(screen.getByTestId('comments-chip')).toHaveTextContent('Comments (0)'));
  });
});

describe('ManuscriptView review threads', () => {
  it('lists threads from the manuscript _review session files', async () => {
    await renderReviewed();
    await openReviewPanel();
    const row = await screen.findByTestId('thread-row');
    expect(row).toHaveAttribute('data-thread-id', 'sari-7k2f');
    expect(row).toHaveTextContent('Consider tightening this sentence.');
  });
  it('renders an anonymous reader threads without Accept, Reply or Save controls', async () => {
    await renderReviewed('');
    await openReviewPanel();
    const row = await screen.findByTestId('thread-row');
    fireEvent.click(within(row).getByTestId('thread-compact'));
    expect(await screen.findByTestId('thread-card')).toHaveTextContent('Consider tightening this sentence.');
    expect(screen.queryByRole('button', { name: 'Accept' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Reply' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Save' })).toBeNull();
  });
  it('renders no save bar for a signed-in editor when reviewSaveBar is false', async () => {
    await renderReviewed('budi', { reviewSaveBar: false });
    await openReviewPanel();
    expect(await screen.findByTestId('thread-row')).toBeInTheDocument();
    expect(screen.queryByTestId('review-save-bar')).toBeNull();
  });
  it('reports the unsaved review count through onReviewUnsavedChange', async () => {
    const onReviewUnsavedChange = vi.fn();
    await renderReviewed('budi', { reviewSaveBar: false, reviewStorage: draftStorage(), onReviewUnsavedChange });
    await waitFor(() => expect(onReviewUnsavedChange).toHaveBeenCalledWith(1));
  });
});

describe('ManuscriptView review saving', () => {
  it('delivers a signed-in reader save through the provided save dependencies', async () => {
    const { deps, written, commit, push } = makeSaveDeps();
    await renderReviewed('budi', { reviewStorage: draftStorage(), reviewSaveDeps: deps, reviewBase: BASE });
    fireEvent.click(await screen.findByTestId('comments-chip'));
    fireEvent.click(await screen.findByTestId('save-bar-save'));
    await waitFor(() => expect(commit).toHaveBeenCalled());
    expect(push).toHaveBeenCalled();
    const sessionPath = [...written.keys()].find((path) => path.includes('/_review/'));
    expect(sessionPath).toMatch(/^manuscripts\/reviewed\/_review\/.*-budi\.yml$/);
  });
  it('offers an anonymous reader a Sign in to save link while work is unsaved', async () => {
    window.history.replaceState({}, '', '/konsulin-care/citizen-science?manuscript=intro');
    await renderReviewed('', { reviewStorage: draftStorage() });
    await openReviewPanel();
    const link = await screen.findByTestId('save-bar-sign-in');
    expect(link).toHaveTextContent('Sign in to save');
    const href = loginUrl('/konsulin-care/citizen-science?manuscript=intro');
    expect(link).toHaveAttribute('href', href);
    window.history.replaceState({}, '', '/');
  });
  it('shows no save controls to an anonymous reader without unsaved work', async () => {
    await renderReviewed('');
    await openReviewPanel();
    expect(await screen.findByTestId('thread-row')).toBeInTheDocument();
    expect(screen.queryByTestId('review-save-bar')).toBeNull();
    expect(screen.queryByTestId('save-bar-sign-in')).toBeNull();
  });
});
