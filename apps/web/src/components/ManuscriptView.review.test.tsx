// @vitest-environment jsdom
/** ManuscriptView review integration: sessions, sidebar, save controls and transcribing. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor, within, act } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { MemoryWorkspace } from '@opendraft/workspace';
import { serializeSession } from '@opendraft/review';
import type { ReviewDecision, ReviewItem } from '@opendraft/review';
import type { DraftStorage } from '../review/draft-store';
import { setEditorMode, setEditorShowComments, requestMode } from '../review/editor-mode';
import type { PushOutcome, ReviewSaveDeps } from '../review/save-review';
import { resetReviewSidebar, closeReviewSidebar, sidebarPresent } from '../review/review-sidebar-store';
import { installBlockBodyHarness, uninstallBlockBodyHarness } from '../block-editor/block-body-harness';
import { ManuscriptView } from './ManuscriptView';
import type { ManuscriptViewProps } from './ManuscriptView';
const DIR = 'manuscripts/reviewed';
const PROJECT = 'project-review';
const BASE = 'a'.repeat(40);
const BLOCK = 'blocks/_intro.qmd';
const ARTICLE = ['---\nmetadata-files:\n- _author.yml\n---', '{{< include blocks/_intro.qmd >}}', '::: {#refs}\n:::'].join('\n\n') + '\n';
const INTRO = '# Introduction {#sec-intro .deo-section}\n\nHello world.\n';
const session = (items: ReviewItem[]): string => serializeSession({ schema: 'opendraft/review@1', base: BASE, items });
const roundSession = (reviewers: string[], items: ReviewItem[] = []): string =>
  serializeSession({ schema: 'opendraft/review@1', base: BASE, request: { reviewers }, items });
const comment = (id: string, text: string, at: string): ReviewItem => ({ id, file: BLOCK, start: 41, end: 46, exact: 'Hello', comment: text, at });
const suggestion = (id: string, replace: string, at: string): ReviewItem => ({ id, file: BLOCK, start: 41, end: 46, exact: 'Hello', replace, at });
const decision = (re: string, verdict: ReviewDecision, at: string): ReviewItem => ({ re, decision: verdict, at });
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
    get: async (key) => store.get(key) ?? null, set: async (key, value) => void store.set(key, value),
    delete: async (key) => void store.delete(key),
  };
}
const draftStorage = (): DraftStorage => fixtureStorage([[DRAFT_KEY, DRAFT]]);
const transcribeStorage = (): DraftStorage =>
  fixtureStorage([[DRAFT_KEY, DRAFT], [`${DRAFT_KEY}:meta`, '{"from":"Prof. Siti"}']]);
function saveDeps(outcome: PushOutcome = 'ok'): { deps: ReviewSaveDeps; pushes: string[] } {
  const pushes: string[] = [];
  const deps: ReviewSaveDeps = {
    readPrevious: async () => null, writeFiles: async () => undefined,
    commit: async () => 'b'.repeat(40), createReviewBranch: async () => undefined,
    openPullRequest: async () => undefined, clearDraft: async () => undefined,
    push: async (ref) => { pushes.push(ref); return outcome; },
  };
  return { deps, pushes };
}
async function renderSessions(sessions: Readonly<Record<string, string>>, reviewLogin = 'budi', overrides: Partial<ManuscriptViewProps> = {}) {
  const workspace = new MemoryWorkspace();
  await workspace.writeFile(`${DIR}/article.qmd`, ARTICLE);
  await workspace.writeFile(`${DIR}/${BLOCK}`, INTRO);
  for (const [path, content] of Object.entries(sessions)) await workspace.writeFile(path, content);
  return render(
    <ManuscriptView workspace={workspace} dir={DIR} projectKey={PROJECT} readOnly
      reviewLogin={reviewLogin} reviewCanPush={reviewLogin !== ''} {...overrides} />,
  );
}
const renderReviewed = (reviewLogin = 'budi', overrides: Partial<ManuscriptViewProps> = {}) =>
  renderSessions({ [`${DIR}/_review/20261127-100000-sari.yml`]: SESSION }, reviewLogin, overrides);
async function openReviewPanel(): Promise<void> {
  if (screen.queryByTestId('review-sidebar') !== null) return;
  fireEvent.click(await screen.findByTestId('comments-chip'));
}
function waitForHighlights(): Promise<void> {
  return waitFor(() => expect(document.querySelector('.od-thread')).not.toBeNull(), { timeout: 10000 });
}
function appendHighlight(host: HTMLElement, scrollIntoView?: () => void): HTMLElement {
  const mark = document.createElement('span');
  mark.className = 'od-thread'; mark.setAttribute('data-thread-id', 'sari-7k2f');
  if (scrollIntoView) mark.scrollIntoView = scrollIntoView;
  host.appendChild(mark); return mark;
}
const originalMatchMedia = Object.getOwnPropertyDescriptor(window, 'matchMedia');
function stubWidthPx(width: number): void {
  Object.defineProperty(window, 'matchMedia', {
    configurable: true, writable: true,
    value: (query: string): MediaQueryList => {
      const [rule, bound] = /(max|min)-width:\s*(\d+)px/.exec(query)?.slice(1) ?? [];
      const max = rule === 'max' ? width <= Number(bound) : false;
      const matches = rule === 'min' ? width >= Number(bound) : max;
      return { matches, media: query, onchange: null, dispatchEvent: () => false,
        addEventListener: () => undefined, removeEventListener: () => undefined,
        addListener: () => undefined, removeListener: () => undefined, } as unknown as MediaQueryList;
    },
  });
}
const stubViewport = (narrowViewport: boolean): void => stubWidthPx(narrowViewport ? 375 : 1280);
function scrollContainerOf(node: Element | null): HTMLElement | null {
  if (node instanceof HTMLElement && node.style.overflow === 'auto') return node;
  if (node instanceof HTMLElement) {
    const inner = [...node.querySelectorAll<HTMLElement>('div')].find((el) => el.style.overflow === 'auto');
    if (inner) return inner;
  }
  let current = node instanceof HTMLElement ? node.parentElement : null;
  while (current !== null && current.style.overflow !== 'auto') current = current.parentElement;
  return current;
}
afterEach(() => {
  setEditorMode('editing'); setEditorShowComments(true); resetReviewSidebar();
  if (originalMatchMedia) Object.defineProperty(window, 'matchMedia', originalMatchMedia);
  else delete (window as unknown as { matchMedia?: unknown }).matchMedia;
});
beforeEach(() => resetReviewSidebar());
describe('ManuscriptView reader sidebar on load', () => {
  it.each([[false, 'review-sidebar'], [true, 'comments-chip']])('loads narrow=%s', async (narrow, id) => {
    stubViewport(narrow as boolean);
    await renderReviewed();
    expect(await screen.findByTestId(id as string)).toBeInTheDocument();
    if (narrow === true) expect(screen.queryByTestId('review-sidebar')).toBeNull();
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
    setEditorShowComments(false); setEditorMode('suggesting');
    await renderReviewed();
    expect(await screen.findByTestId('comments-chip')).toHaveTextContent('Comments (1)');
    const surface = screen.getByTestId('manuscript-view');
    await waitFor(() => expect(surface.className).not.toContain('od-suggesting'));
    await waitForHighlights();
  }, 20000);
  it('keeps the comments chip and inline highlights after closing the review sidebar', async () => {
    await renderReviewed(); await waitForHighlights();
    await openReviewPanel();
    expect(await screen.findByTestId('review-sidebar')).toBeInTheDocument();
    fireEvent.click(await screen.findByTestId('review-sidebar-close'));
    expect(screen.queryByTestId('review-sidebar')).toBeNull(); expect(screen.getByTestId('comments-chip')).toHaveTextContent('Comments (1)');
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
  it('lists threads from the manuscript _review session files', async () => {
    await renderReviewed();
    await openReviewPanel();
    const row = await screen.findByTestId('thread-row'); expect(row).toHaveAttribute('data-thread-id', 'sari-7k2f');
    expect(row).toHaveTextContent('Consider tightening this sentence.');
  });
  it('renders no save bar for a signed-in editor when reviewSaveBar is false', async () => {
    await renderReviewed('budi', { reviewSaveBar: false }); await openReviewPanel();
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
  const cases: ReadonlyArray<[string, string, DraftStorage, boolean]> = [
    ['signed-in owner', 'budi', fixtureStorage(), true], ['signed-in reader', 'budi', draftStorage(), false],
    ['anonymous reader with unsaved work', '', draftStorage(), false], ['anonymous reader opening a thread', '', fixtureStorage(), true],
  ];
  it.each(cases)('shows a %s no decision or save controls', async (_who, login, storage, card) => {
    await renderReviewed(login, { reviewStorage: storage });
    await openReviewPanel();
    if (card) {
      const row = await screen.findByTestId('thread-row');
      fireEvent.click(within(row).getByTestId('thread-compact'));
      expect(await screen.findByTestId('thread-card')).toHaveTextContent('Consider tightening this sentence.');
    } else {
      expect(await screen.findByTestId('review-sidebar')).toBeInTheDocument();
    }
    for (const name of ['Accept', 'Reject', 'Resolve', 'Save']) {
      expect(screen.queryByRole('button', { name })).toBeNull();
    }
    for (const id of ['round-bar', 'review-save-bar', 'save-bar-save', 'save-bar-sign-in']) {
      expect(screen.queryByTestId(id)).toBeNull();
    }
  });
});
describe('ManuscriptView sidebar layout', () => {
  it('reserves right padding on the scroll container while the sidebar pushes content', async () => {
    stubViewport(false);
    await renderReviewed();
    expect(await screen.findByTestId('review-sidebar')).toBeInTheDocument();
    const scroll = scrollContainerOf(screen.getByTestId('manuscript-view'));
    expect(scroll).not.toBeNull();
    expect(scroll?.style.paddingRight).toBe('20rem');
    act(() => closeReviewSidebar());
    expect(scroll?.style.paddingRight).toBe('');
  });
  it('leaves the scroll container unpadded when the sidebar overlays on wide viewports', async () => {
    stubWidthPx(1408);
    await renderReviewed();
    expect(await screen.findByTestId('review-sidebar')).toHaveAttribute('data-layout', 'overlay');
    const scroll = scrollContainerOf(screen.getByTestId('manuscript-view'));
    expect(scroll?.style.paddingRight).toBe('');
  });
});
describe('ManuscriptView review sidebar presence', () => {
  it('marks the sidebar surface present while mounted', async () => {
    const { unmount } = await renderReviewed(); expect(sidebarPresent()).toBe(true);
    unmount(); expect(sidebarPresent()).toBe(false);
  });
});
describe('ManuscriptView transcribing mode', () => {
  it('saves before leaving transcribing and clears the staged source', async () => {
    const { deps, pushes } = saveDeps(); const storage = transcribeStorage();
    await renderSessions({}, 'budi', { readOnly: false, reviewBase: BASE, reviewStorage: storage, reviewSaveDeps: deps });
    const surface = screen.getByTestId('manuscript-view');
    await waitFor(() => expect(surface).toHaveClass('od-suggesting'));
    await act(async () => { await requestMode('editing'); });
    expect(pushes).toHaveLength(1);
    expect(screen.getByTestId('manuscript-view')).not.toHaveClass('od-suggesting');
    expect(await storage.get(`${DRAFT_KEY}:meta`) ?? '').not.toContain('Prof. Siti');
  });
  it('keeps transcribing and reports a failed save', async () => {
    const { deps, pushes } = saveDeps('failed');
    await renderSessions({}, 'budi', { readOnly: false, reviewBase: BASE, reviewStorage: transcribeStorage(), reviewSaveDeps: deps });
    await waitFor(() => expect(screen.getByTestId('manuscript-view')).toHaveClass('od-suggesting'));
    await act(async () => { await requestMode('editing'); });
    expect(pushes).toHaveLength(1);
    expect(screen.getByTestId('manuscript-view')).toHaveClass('od-suggesting');
    expect(screen.getByRole('alert')).toHaveTextContent('Could not push changes to');
  });
  it('switches modes without saving when nothing is unsaved', async () => {
    const { deps, pushes } = saveDeps();
    await renderSessions({}, 'budi', { readOnly: false, reviewBase: BASE, reviewStorage: fixtureStorage(), reviewSaveDeps: deps });
    await act(async () => { await requestMode('suggesting'); });
    expect(pushes).toHaveLength(0);
    expect(screen.getByTestId('manuscript-view')).toHaveClass('od-suggesting');
  });
});
describe('ManuscriptView editor save and round bars', () => {
  it('keeps the save bar and no round bar without transcription on the editor surface', async () => {
    await renderReviewed('budi', { readOnly: false }); await openReviewPanel();
    expect(screen.getByTestId('review-save-bar')).toBeInTheDocument();
    expect(screen.queryByTestId('round-bar')).toBeNull();
  });
});
