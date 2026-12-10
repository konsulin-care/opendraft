// @vitest-environment jsdom
/**
 * RoundBar tests: the round bar keeps its bulk and transcription controls
 * without a Request review action, and the approve-and-merge action only
 * appears on a pull route whose latest round has no outstanding
 * changes-requested verdict.
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

import { afterEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, within } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';

import type { ReviewRound, Thread } from '@opendraft/review';

import type { UseReviewResult } from './use-review';
import { RoundBar } from './RoundBar';

/** Mutable value returned by the mocked review context. */
const contextState = vi.hoisted(() => ({ value: null as unknown }));

vi.mock('./review-context', () => ({
  useOptionalReviewContext: (): unknown => contextState.value,
}));

vi.mock('../reader/github-tags', () => ({
  listTags: async (): Promise<string[]> => [],
}));

/** Spy on the transcribe dialog opener provided by the host. */
const openTranscribeDialog = vi.hoisted(() => vi.fn());

vi.mock('./TranscribeHost', () => ({ openTranscribeDialog }));

const BASE = 'a'.repeat(40);

/** Build the latest review round with the fields the bar renders. */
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

/** Build a minimal review context with no rounds. */
function emptyReviewState(): UseReviewResult {
  return {
    rounds: [],
    threads: [],
    sessionMeta: {},
    unsavedCount: 0,
    setSessionMeta: vi.fn(),
    stageDecision: vi.fn(),
  } as unknown as UseReviewResult;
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

/** Review context transcribing from the given source. */
function transcribingState(from: string): UseReviewResult {
  return {
    ...reviewState(round()),
    sessionMeta: { from },
  } as unknown as UseReviewResult;
}

/** Render the bar inside the given URL and review state. */
function renderBar(pathname: string, latest: ReviewRound, threads: readonly Thread[] = []) {
  window.history.pushState({}, '', pathname);
  contextState.value = reviewState(latest, threads);
  return render(<RoundBar />);
}

afterEach(() => {
  window.history.pushState({}, '', '/');
  contextState.value = null;
});

describe('RoundBar review actions', () => {
  it('renders no Request review action while the bulk and transcription controls render', () => {
    renderBar('/octocat/draft/pull/12', round());

    expect(screen.queryByRole('button', { name: 'Request review' })).not.toBeInTheDocument();
    expect(screen.queryByTestId('request-review-dialog')).not.toBeInTheDocument();
    expect(screen.getByTestId('bulk-actions')).toBeInTheDocument();
    expect(screen.queryByTestId('transcribe-control')).toBeNull();
  });

  it('renders the bulk actions without a review round and without the transcribe control', () => {
    window.history.pushState({}, '', '/octocat/draft');
    contextState.value = emptyReviewState();
    render(<RoundBar />);

    expect(screen.queryByRole('button', { name: 'Request review' })).not.toBeInTheDocument();
    expect(screen.getByTestId('bulk-actions')).toBeInTheDocument();
    expect(screen.queryByTestId('transcribe-control')).toBeNull();
  });

  it('no longer imports the request review dialog', () => {
    const source = readFileSync(resolve(process.cwd(), 'src/review/RoundBar.tsx'), 'utf8');

    expect(source).not.toContain('RequestReviewDialog');
  });

  it('renders no readiness panel or Revision needed badge with a latest round', () => {
    renderBar('/octocat/draft/pull/12', round({ verdicts: { budi: 'changes-requested' }, overdue: true }));

    expect(screen.queryByTestId('readiness-panel')).not.toBeInTheDocument();
    expect(screen.queryByText('Revision needed')).not.toBeInTheDocument();
  });
});

describe('RoundBar transcribing attribution', () => {
  it('shows a slim strip naming the staged source without change or stop actions', () => {
    window.history.pushState({}, '', '/octocat/draft/pull/12');
    contextState.value = transcribingState('Abua');
    render(<RoundBar />);

    const strip = screen.getByTestId('transcribe-strip');
    expect(strip).toHaveTextContent('Transcribing feedback from Abua');
    expect(within(strip).queryByRole('button', { name: 'Change' })).not.toBeInTheDocument();
    expect(within(strip).queryByRole('button', { name: 'Stop' })).not.toBeInTheDocument();
  });

  it('opens the transcribe dialog when clicked', () => {
    openTranscribeDialog.mockClear();
    window.history.pushState({}, '', '/octocat/draft/pull/12');
    contextState.value = transcribingState('Abua');
    render(<RoundBar />);

    fireEvent.click(screen.getByTestId('transcribe-strip'));

    expect(openTranscribeDialog).toHaveBeenCalledTimes(1);
  });
});

describe('RoundBar approve and merge visibility', () => {
  it('shows Approve & merge on a pull route when no changes-requested verdict is outstanding', () => {
    renderBar('/octocat/draft/pull/12', round({ verdicts: { budi: 'approve' } }));

    expect(screen.getByRole('button', { name: 'Approve & merge' })).toBeInTheDocument();
  });

  it('hides Approve & merge when a changes-requested verdict is outstanding', () => {
    renderBar('/octocat/draft/pull/12', round({ verdicts: { budi: 'changes-requested' } }));

    expect(screen.queryByRole('button', { name: 'Approve & merge' })).not.toBeInTheDocument();
  });

  it('hides Approve & merge when the route has no pull', () => {
    renderBar('/octocat/draft', round({ verdicts: { budi: 'approve' } }));

    expect(screen.queryByRole('button', { name: 'Approve & merge' })).not.toBeInTheDocument();
  });

  it('opens the approve and merge dialog when clicked', () => {
    renderBar('/octocat/draft/pull/12', round({ verdicts: { budi: 'approve' } }));

    fireEvent.click(screen.getByRole('button', { name: 'Approve & merge' }));

    expect(screen.getByRole('dialog', { name: 'Approve and merge round' })).toBeInTheDocument();
  });
});
