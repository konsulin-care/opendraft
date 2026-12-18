// @vitest-environment jsdom
/**
 * ReviewFooter tests: the approve-and-merge action only appears on a pull
 * route whose latest round has no outstanding changes-requested verdict.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';

import type { ReviewRound, Thread } from '@opendraft/review';

import type { UseReviewResult } from './use-review';
import { ReviewFooter } from './ReviewFooter';

/** Mutable value returned by the mocked review context. */
const contextState = vi.hoisted(() => ({ value: null as unknown }));

vi.mock('./review-context', () => ({
  useOptionalReviewContext: (): unknown => contextState.value,
}));

vi.mock('../reader/github-tags', () => ({
  listTags: async (): Promise<string[]> => [],
}));

const BASE = 'a'.repeat(40);

/** Build the latest review round with the fields the footer needs. */
function round(overrides: Partial<ReviewRound> = {}): ReviewRound {
  return {
    index: 2,
    path: 'reviews/sari/sari-20260101-000000.yaml',
    author: 'sari',
    base: BASE,
    start: '20260101-000000',
    end: null,
    reviewers: ['@budi'],
    sessions: [],
    verdicts: { budi: 'comment' },
    awaiting: [],
    overdue: false,
    ...overrides,
  };
}

/** Build a minimal review context around one round. */
function reviewState(latest: ReviewRound, threads: readonly Thread[] = []): UseReviewResult {
  return {
    rounds: [latest],
    threads: [...threads],
    sessionMeta: {},
    unsavedCount: 0,
    setSessionMeta: vi.fn(),
    stageDecision: vi.fn(),
    save: vi.fn(async () => ({ ok: true })),
  } as unknown as UseReviewResult;
}

/** Render the footer inside the given URL and review state. */
function renderFooter(pathname: string, latest: ReviewRound, threads: readonly Thread[] = []) {
  window.history.pushState({}, '', pathname);
  contextState.value = reviewState(latest, threads);
  return render(<ReviewFooter />);
}

afterEach(() => {
  window.history.pushState({}, '', '/');
  contextState.value = null;
});

describe('ReviewFooter approve and merge visibility', () => {
  it('shows Approve & merge on a pull route when no changes-requested verdict is outstanding', () => {
    renderFooter('/octocat/draft/pull/12', round({ verdicts: { budi: 'approve' } }));

    expect(screen.getByRole('button', { name: 'Approve & merge' })).toBeInTheDocument();
  });

  it('hides Approve & merge when a changes-requested verdict is outstanding', () => {
    renderFooter('/octocat/draft/pull/12', round({ verdicts: { budi: 'changes-requested' } }));

    expect(screen.queryByRole('button', { name: 'Approve & merge' })).not.toBeInTheDocument();
  });

  it('hides Approve & merge when the route has no pull', () => {
    renderFooter('/octocat/draft', round({ verdicts: { budi: 'approve' } }));

    expect(screen.queryByRole('button', { name: 'Approve & merge' })).not.toBeInTheDocument();
  });

  it('opens the approve and merge dialog when clicked', () => {
    renderFooter('/octocat/draft/pull/12', round({ verdicts: { budi: 'approve' } }));

    fireEvent.click(screen.getByRole('button', { name: 'Approve & merge' }));

    expect(screen.getByRole('dialog', { name: 'Approve and merge round' })).toBeInTheDocument();
  });

  it('exposes the approve-merge-open testid and opens the dialog from it', () => {
    renderFooter('/octocat/draft/pull/12', round({ verdicts: { budi: 'approve' } }));

    const button = screen.getByTestId('approve-merge-open');

    expect(button).toBeInTheDocument();
    fireEvent.click(button);
    expect(screen.getByRole('dialog', { name: 'Approve and merge round' })).toBeInTheDocument();
  });

  it('resolves the pull route from the inner path under /@demo/<id>/', () => {
    renderFooter(
      '/@demo/approve-merge/octocat/draft/pull/12',
      round({ verdicts: { budi: 'approve' } }),
    );

    expect(screen.getByRole('button', { name: 'Approve & merge' })).toBeInTheDocument();
  });
});
