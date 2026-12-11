// @vitest-environment jsdom
/**
 * Review panel toolbar: the filter popover, active-filter chips and how
 * search narrows within the active filter set.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';

import { ReviewPanel } from './ReviewPanel';
import type { ViewThread } from './thread-view';

/** Mutable value returned by the mocked review context. */
const contextState = vi.hoisted(() => ({ value: null as unknown }));

vi.mock('./review-context', () => ({
  useOptionalReviewContext: (): unknown => contextState.value,
}));

/** Build a review context around a staged-decision spy. */
function reviewContext(options: { readOnly?: boolean; stageDecision?: ReturnType<typeof vi.fn> } = {}) {
  return {
    rounds: [],
    threads: [],
    sessionMeta: {},
    unsavedCount: 0,
    readOnly: options.readOnly ?? false,
    setSessionMeta: vi.fn(),
    stageDecision: options.stageDecision ?? vi.fn(),
    save: vi.fn(async () => ({ ok: true })),
  };
}

/** Base commit shared by the test threads. */
const BASE = 'a'.repeat(40);

/** Block order of the test manuscript. */
const BLOCK_ORDER = ['blocks/_intro.qmd', 'blocks/_middle.qmd'];

/**
 * Build one open thread for the toolbar tests.
 *
 * @param spec - Fields overriding the thread defaults.
 * @returns A view thread anchored to the intro block.
 */
function thread(spec: Partial<ViewThread> & { id: string }): ViewThread {
  const { id, ...rest } = spec;
  return {
    id,
    author: 'budi',
    kind: 'comment',
    base: BASE,
    at: '2026-11-27T10:00:00Z',
    state: 'open',
    replies: [],
    file: BLOCK_ORDER[0]!,
    ...rest,
  };
}

/**
 * Render the panel with one or more threads.
 *
 * @param threads - Threads shown by the panel.
 * @param projectKey - Optional project key used by filter persistence.
 * @returns The testing-library render result.
 */
function renderPanel(threads: readonly ViewThread[], projectKey?: string) {
  return render(
    <ReviewPanel
      threads={threads}
      me="budi"
      canPush
      blockOrder={BLOCK_ORDER}
      projectKey={projectKey}
      viewportHeight={600}
    />,
  );
}

/** Ids of the rendered thread rows, in display order. */
function renderedIds(): string[] {
  return [...document.querySelectorAll('[data-testid="thread-row"]')].map(
    (row) => row.getAttribute('data-thread-id') ?? '',
  );
}

/** Open the filter popover. */
function openFilter(): void {
  fireEvent.click(screen.getByTestId('filter-button'));
}

/** Labels of the active-filter chips. */
function chipLabels(): string[] {
  return screen
    .queryAllByTestId('active-filter-chip')
    .map((chip) => chip.textContent?.replace('×', '').trim() ?? '');
}

/** Threads with two kinds plus a resolved thread hidden by the default filter. */
function mixedThreads(): ViewThread[] {
  return [
    thread({ id: 'comment-1', kind: 'comment', comment: 'Fix the typo' }),
    thread({ id: 'comment-2', kind: 'comment', comment: 'Great intro' }),
    thread({ id: 'suggestion-1', kind: 'suggestion', start: 4, replace: 'Fix the typo' }),
    thread({ id: 'resolved-1', state: 'resolved' }),
  ];
}

describe('ReviewPanel filter popover and chips', () => {
  it('narrows to suggestions with a removable chip and restores open-only on Clear', () => {
    renderPanel(mixedThreads());
    expect(renderedIds().sort()).toEqual(['comment-1', 'comment-2', 'suggestion-1']);

    openFilter();
    fireEvent.click(screen.getByTestId('filter-kind-suggestion'));
    expect(renderedIds()).toEqual(['suggestion-1']);
    expect(chipLabels()).toEqual(['Open', 'Suggestions']);

    fireEvent.click(screen.getByRole('button', { name: 'Remove Suggestions' }));
    expect(renderedIds().sort()).toEqual(['comment-1', 'comment-2', 'suggestion-1']);
    expect(chipLabels()).toEqual(['Open']);

    fireEvent.click(screen.getByTestId('filter-kind-suggestion'));
    expect(renderedIds()).toEqual(['suggestion-1']);

    fireEvent.click(screen.getByRole('button', { name: 'Clear' }));
    expect(renderedIds().sort()).toEqual(['comment-1', 'comment-2', 'suggestion-1']);
    expect(chipLabels()).toEqual(['Open']);
  });
});

describe('ReviewPanel filter persistence', () => {
  beforeEach(() => localStorage.clear());

  it('restores a chosen filter when the panel remounts with the same projectKey', () => {
    const threads = mixedThreads();
    const first = renderPanel(threads, 'project-toolbar-persist');
    openFilter();
    fireEvent.click(screen.getByTestId('filter-kind-suggestion'));
    expect(renderedIds()).toEqual(['suggestion-1']);
    first.unmount();

    renderPanel(threads, 'project-toolbar-persist');
    expect(renderedIds()).toEqual(['suggestion-1']);
    expect(chipLabels()).toEqual(['Open', 'Suggestions']);
  });
});

describe('ReviewPanel bulk actions', () => {
  const stageDecision = vi.fn();

  beforeEach(() => {
    stageDecision.mockClear();
    contextState.value = reviewContext({ stageDecision });
  });

  afterEach(() => {
    contextState.value = null;
  });

  it('counts and stages only the shown suggestions while the Suggestions filter is active', async () => {
    renderPanel([
      thread({ id: 'comment-1', kind: 'comment', author: 'sari', comment: 'Fix the typo' }),
      thread({ id: 'suggestion-1', kind: 'suggestion', author: 'sari', start: 4 }),
      thread({ id: 'suggestion-2', kind: 'suggestion', author: 'sari', start: 8 }),
    ]);

    expect(screen.getByTestId('bulk-actions')).toHaveTextContent('3 shown');

    openFilter();
    fireEvent.click(screen.getByTestId('filter-kind-suggestion'));

    expect(screen.getByTestId('bulk-actions')).toHaveTextContent('2 shown');
    fireEvent.click(screen.getByRole('button', { name: 'Accept all' }));
    fireEvent.click(screen.getByRole('button', { name: 'Confirm' }));

    await waitFor(() => {
      expect(stageDecision).toHaveBeenCalledWith('suggestion-1', 'accepted');
      expect(stageDecision).toHaveBeenCalledWith('suggestion-2', 'accepted');
    });
    expect(stageDecision).not.toHaveBeenCalledWith('comment-1', 'accepted');
  });

  it('is absent on a read-only surface', () => {
    contextState.value = reviewContext({ readOnly: true });
    renderPanel([thread({ id: 'comment-1' })]);

    expect(screen.queryByTestId('bulk-actions')).not.toBeInTheDocument();
  });

  it('is absent when no thread is shown', () => {
    renderPanel([thread({ id: 'resolved-1', state: 'resolved' })]);

    expect(screen.queryByTestId('bulk-actions')).not.toBeInTheDocument();
  });
});

describe('ReviewPanel search within the filter', () => {
  it('narrows within the active filter set and finds a thread by reviewer name', () => {
    renderPanel([
      thread({ id: 'comment-1', kind: 'comment', from: 'Ada', comment: 'Fix the typo' }),
      thread({ id: 'comment-2', kind: 'comment', from: 'Bob', comment: 'Great intro' }),
      thread({ id: 'suggestion-1', kind: 'suggestion', from: 'Ada', start: 4 }),
    ]);

    openFilter();
    fireEvent.click(screen.getByTestId('filter-kind-comment'));
    expect(renderedIds().sort()).toEqual(['comment-1', 'comment-2']);

    const search = screen.getByPlaceholderText('Search');
    fireEvent.change(search, { target: { value: 'ada' } });
    expect(renderedIds()).toEqual(['comment-1']);

    fireEvent.change(search, { target: { value: 'great' } });
    expect(renderedIds()).toEqual(['comment-2']);

    fireEvent.click(screen.getByTestId('filter-kind-comment'));
    fireEvent.click(screen.getByTestId('filter-kind-suggestion'));
    fireEvent.change(search, { target: { value: 'ada' } });
    expect(renderedIds()).toEqual(['suggestion-1']);
  });
});
