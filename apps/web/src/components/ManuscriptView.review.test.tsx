// @vitest-environment jsdom
/**
 * ManuscriptView review integration: threads loaded from the manuscript's
 * `_review` session files render in the sidebar, the comments chip counts the
 * open ones, and anonymous readers get no decision or save controls.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor, within, act } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { MemoryWorkspace } from '@opendraft/workspace';
import { serializeSession } from '@opendraft/review';
import type { ReviewDecision, ReviewItem } from '@opendraft/review';
import type { DraftStorage } from '../review/draft-store';
import { setEditorMode, setEditorShowComments } from '../review/editor-mode';
import { resetReviewSidebar, closeReviewSidebar } from '../review/review-sidebar-store';
import { installBlockBodyHarness, uninstallBlockBodyHarness } from '../block-editor/block-body-harness';
import { ManuscriptView } from './ManuscriptView';
import type { ManuscriptViewProps } from './ManuscriptView';
const DIR = 'manuscripts/reviewed';
const PROJECT = 'project-review';
const BASE = 'a'.repeat(40);
const BLOCK = 'blocks/_intro.qmd';
const ARTICLE = ['---\nmetadata-files:\n- _author.yml\n---', '{{< include blocks/_intro.qmd >}}', '::: {#refs}\n:::'].join('\n\n') + '\n';
const INTRO = '# Introduction {#sec-intro .deo-section}\n\nHello world.\n';
function session(items: ReviewItem[]): string {
  return serializeSession({ schema: 'opendraft/review@1', base: BASE, items });
}
/** A session that opens a review round with the given request. */
const roundSession = (reviewers: string[], items: ReviewItem[] = []): string =>
  serializeSession({ schema: 'opendraft/review@1', base: BASE, request: { reviewers }, items });
function comment(id: string, text: string, at: string): ReviewItem {
  return { id, file: BLOCK, start: 41, end: 46, exact: 'Hello', comment: text, at };
}
function suggestion(id: string, replace: string, at: string): ReviewItem {
  return { id, file: BLOCK, start: 41, end: 46, exact: 'Hello', replace, at };
}
function decision(re: string, verdict: ReviewDecision, at: string): ReviewItem {
  return { re, decision: verdict, at };
}
const SESSION = session([comment('sari-7k2f', 'Consider tightening this sentence.', '2026-11-27T10:00:00Z')]);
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
const DRAFT_KEY = `review-draft:${PROJECT}:${DIR}`;
const DRAFT = JSON.stringify({ version: 1, items: [comment('budi-3x9a', 'Draft note.', '2026-11-27T11:00:00Z')], replies: [], decisions: [] });
function fixtureStorage(entries: readonly (readonly [string, string])[] = []): DraftStorage {
  const store = new Map(entries);
  return {
    get: async (key) => store.get(key) ?? null,
    set: async (key, value) => void store.set(key, value),
    delete: async (key) => void store.delete(key),
  };
}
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
    <ManuscriptView workspace={workspace} dir={DIR} projectKey={PROJECT} readOnly
      reviewLogin={reviewLogin} reviewCanPush={reviewLogin !== ''} {...overrides} />,
  );
}
/** Render the manuscript view over a workspace holding the single SESSION fixture. */
async function renderReviewed(reviewLogin = 'budi', overrides: Partial<ManuscriptViewProps> = {}) {
  return renderSessions({ [`${DIR}/_review/20261127-100000-sari.yml`]: SESSION }, reviewLogin, overrides);
}
/** Open the review thread list through its comments chip. */
async function openReviewPanel(): Promise<void> {
  if (screen.queryByTestId('review-sidebar') !== null) return;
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
const originalMatchMedia = Object.getOwnPropertyDescriptor(window, 'matchMedia');
function stubViewport(narrowViewport: boolean): void {
  const width = narrowViewport ? 375 : 1280;
  Object.defineProperty(window, 'matchMedia', {
    configurable: true, writable: true,
    value: (query: string): MediaQueryList => {
      const max = /max-width:\s*(\d+)px/.exec(query);
      const min = /min-width:\s*(\d+)px/.exec(query);
      const matches = max !== null ? width <= Number(max[1]) : min !== null ? width >= Number(min[1]) : false;
      return {
        matches, media: query, onchange: null,
        addEventListener: () => undefined, removeEventListener: () => undefined,
        addListener: () => undefined, removeListener: () => undefined,
        dispatchEvent: () => false,
      } as unknown as MediaQueryList;
    },
  });
}
afterEach(() => {
  setEditorMode('editing');
  setEditorShowComments(true);
  resetReviewSidebar();
  if (originalMatchMedia) Object.defineProperty(window, 'matchMedia', originalMatchMedia);
});
beforeEach(() => resetReviewSidebar());

describe('ManuscriptView reader sidebar on load', () => {
  it('opens the review sidebar on load on a wide viewport', async () => {
    stubViewport(false);
    await renderReviewed();
    expect(await screen.findByTestId('review-sidebar')).toBeInTheDocument();
  });
  it('keeps the review sidebar closed on load on a narrow viewport', async () => {
    stubViewport(true);
    await renderReviewed();
    expect(await screen.findByTestId('comments-chip')).toBeInTheDocument();
    expect(screen.queryByTestId('review-sidebar')).toBeNull();
  });
});

describe('ManuscriptView review panel visibility', () => {
  it('hides the review panel until the comments chip opens it', async () => {
    await renderReviewed();
    const chip = await screen.findByTestId('comments-chip');
    expect(chip).toHaveTextContent('Comments (1)');
    act(() => closeReviewSidebar());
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
    await renderReviewed('budi', { readOnly: false, reviewStorage: fixtureStorage() });
    expect(await screen.findByTestId('comments-chip')).toHaveTextContent('Comments (1)');
    await openReviewPanel();
    fireEvent.click(within(await screen.findByTestId('thread-row')).getByTestId('thread-compact'));
    fireEvent.click(await screen.findByRole('button', { name: 'Resolve' }));
    await waitFor(() => expect(screen.getByTestId('comments-chip')).toHaveTextContent('Comments (0)'));
  });
});

describe('ManuscriptView review threads', () => {
  it('hides the round bar on a read-only surface', async () => {
    await renderReviewed();
    await openReviewPanel();
    expect(await screen.findByTestId('thread-row')).toBeInTheDocument();
    expect(screen.queryByTestId('round-bar')).toBeNull();
  });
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
  it('reports the folded review round count through onReviewRoundCountChange', async () => {
    const onReviewRoundCountChange = vi.fn();
    await renderSessions({
      [`${DIR}/_review/20261127-100000-sari.yml`]: roundSession(['sari'], [comment('sari-7k2f', 'Round one.', '2026-11-27T10:00:00Z')]),
      [`${DIR}/_review/20261128-100000-dewi.yml`]: roundSession(['dewi'], [comment('dewi-8m3k', 'Round two.', '2026-11-28T10:00:00Z')]),
    }, 'budi', { onReviewRoundCountChange });
    await waitFor(() => expect(onReviewRoundCountChange).toHaveBeenLastCalledWith(2));
  });
});
describe('ManuscriptView read-only save controls', () => {
  it('shows a signed-in owner no decision controls', async () => {
    await renderReviewed('budi', { reviewStorage: fixtureStorage() });
    await openReviewPanel();
    const row = await screen.findByTestId('thread-row');
    fireEvent.click(within(row).getByTestId('thread-compact'));
    expect(await screen.findByTestId('thread-card')).toHaveTextContent(
      'Consider tightening this sentence.',
    );
    expect(screen.queryByRole('button', { name: 'Accept' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Reject' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Resolve' })).toBeNull();
  });
  it('shows a signed-in reader no save controls', async () => {
    await renderReviewed('budi', { reviewStorage: draftStorage() });
    await openReviewPanel();
    expect(await screen.findByTestId('review-sidebar')).toBeInTheDocument();
    expect(screen.queryByTestId('review-save-bar')).toBeNull();
    expect(screen.queryByTestId('save-bar-save')).toBeNull();
  });
  it('shows an anonymous reader no sign-in save prompt while work is unsaved', async () => {
    await renderReviewed('', { reviewStorage: draftStorage() });
    await openReviewPanel();
    expect(await screen.findByTestId('review-sidebar')).toBeInTheDocument();
    expect(screen.queryByTestId('review-save-bar')).toBeNull();
    expect(screen.queryByTestId('save-bar-sign-in')).toBeNull();
  });
  it('shows no save controls to an anonymous reader without unsaved work', async () => {
    await renderReviewed('');
    await openReviewPanel();
    expect(await screen.findByTestId('thread-row')).toBeInTheDocument();
    expect(screen.queryByTestId('review-save-bar')).toBeNull();
    expect(screen.queryByTestId('save-bar-sign-in')).toBeNull();
  });
});

describe('ManuscriptView editor save and round bars', () => {
  it('keeps the round bar and the save bar on the editor surface', async () => {
    await renderReviewed('budi', { readOnly: false });
    await openReviewPanel();
    expect(await screen.findByTestId('round-bar')).toBeInTheDocument();
    expect(screen.getByTestId('review-save-bar')).toBeInTheDocument();
  });
});
