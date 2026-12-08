// @vitest-environment jsdom
/**
 * BulkActions tests: staging one decision on every eligible thread and
 * reporting the suggestions skipped by an overlapping bulk accept.
 */
import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';

import type { ReviewRound, Thread } from '@opendraft/review';

import { BulkActions } from './BulkActions';

const BASE = 'a'.repeat(40);

/**
 * Build a folded thread with sensible defaults.
 *
 * @param id - Thread id.
 * @param overrides - Fields overriding the defaults.
 * @returns A folded thread ready for bulk selection.
 */
function thread(id: string, overrides: Partial<Thread> = {}): Thread {
  return {
    id,
    author: 'sari',
    kind: 'comment',
    file: 'blocks/_intro.qmd',
    base: BASE,
    at: '2026-01-01T10:00:00Z',
    state: 'open',
    replies: [],
    ...overrides,
  };
}

/**
 * Build a review round used by the round filter.
 *
 * @returns A round spanning the first day of 2026.
 */
function round(): ReviewRound {
  return {
    index: 1,
    path: 'manuscripts/x/_review/20260101-000000-zara.yml',
    author: 'zara',
    base: BASE,
    start: '20260101-000000',
    end: '20260102-000000',
    reviewers: [],
    sessions: [],
    verdicts: {},
    awaiting: [],
    overdue: false,
  };
}

describe('BulkActions staging', () => {
  it('stages the chosen decision on every target thread through stageDecision', async () => {
    const stageDecision = vi.fn();
    render(
      <BulkActions
        threads={[
          thread('sari-1'),
          thread('sari-2', { file: 'blocks/_body.qmd' }),
          thread('sari-3', { state: 'resolved' }),
        ]}
        onDecide={stageDecision}
        viewer="budi"
        canPush
      />,
    );

    fireEvent.click(screen.getByRole('button', { name: 'Resolve all' }));

    await waitFor(() => {
      expect(stageDecision).toHaveBeenCalledWith('sari-1', 'resolved');
      expect(stageDecision).toHaveBeenCalledWith('sari-2', 'resolved');
    });
    expect(stageDecision).toHaveBeenCalledTimes(2);
    expect(stageDecision).not.toHaveBeenCalledWith('sari-3', 'resolved');
  });
});

describe('BulkActions filtering', () => {
  it('restricts the targets to the selected reviewer and block', async () => {
    const stageDecision = vi.fn();
    render(
      <BulkActions
        threads={[
          thread('sari-1'),
          thread('sari-2', { file: 'blocks/_body.qmd' }),
          thread('budi-1', { author: 'budi' }),
        ]}
        onDecide={stageDecision}
        viewer="budi"
        canPush
      />,
    );

    fireEvent.change(screen.getByLabelText('Reviewer'), {
      target: { value: 'sari' },
    });
    fireEvent.change(screen.getByLabelText('Block'), {
      target: { value: 'blocks/_body.qmd' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Resolve all' }));

    await waitFor(() => {
      expect(stageDecision).toHaveBeenCalledTimes(1);
    });
    expect(stageDecision).toHaveBeenCalledWith('sari-2', 'resolved');
  });
});

describe('BulkActions skipped suggestions', () => {
  it('shows the number of skipped overlapping suggestions after a bulk accept', async () => {
    const stageDecision = vi.fn();
    render(
      <BulkActions
        threads={[
          thread('sari-1', { kind: 'suggestion', start: 0, end: 5 }),
          thread('sari-2', { kind: 'suggestion', start: 3, end: 8 }),
          thread('sari-3', { kind: 'suggestion', start: 10, end: 12 }),
        ]}
        rounds={[round()]}
        onDecide={stageDecision}
        viewer="budi"
        canPush
      />,
    );

    fireEvent.click(screen.getByRole('button', { name: 'Accept all' }));

    await waitFor(() => {
      expect(stageDecision).toHaveBeenCalledWith('sari-1', 'accepted');
      expect(stageDecision).toHaveBeenCalledWith('sari-3', 'accepted');
    });
    expect(stageDecision).not.toHaveBeenCalledWith('sari-2', 'accepted');
    expect(screen.getByRole('status')).toHaveTextContent(
      'Skipped 1 overlapping suggestion',
    );
  });
});
