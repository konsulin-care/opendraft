// @vitest-environment jsdom
/**
 * BulkActions tests: the thin row, the inline confirm step and reporting the
 * suggestions skipped by an overlapping bulk accept.
 */
import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';

import type { Thread } from '@opendraft/review';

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

describe('BulkActions row', () => {
  it('shows the shown count and no reviewer, block or round selects', () => {
    render(
      <BulkActions
        threads={[thread('sari-1'), thread('sari-2'), thread('sari-3')]}
        onDecide={vi.fn()}
      />,
    );

    expect(screen.getByTestId('bulk-actions')).toHaveTextContent('3 shown');
    expect(screen.queryByLabelText('Reviewer')).not.toBeInTheDocument();
    expect(screen.queryByLabelText('Block')).not.toBeInTheDocument();
    expect(screen.queryByLabelText('Round')).not.toBeInTheDocument();
  });
});

describe('BulkActions confirm', () => {
  it('names the eligible count and only stages after confirming', async () => {
    const stageDecision = vi.fn();
    render(
      <BulkActions
        threads={[
          thread('sari-1', { kind: 'suggestion' }),
          thread('sari-2', { kind: 'suggestion', file: 'blocks/_body.qmd' }),
          thread('sari-3', { kind: 'suggestion', state: 'resolved' }),
        ]}
        onDecide={stageDecision}
        viewer="budi"
        canPush
      />,
    );

    fireEvent.click(screen.getByRole('button', { name: 'Reject all' }));
    expect(screen.getByText(/Reject all/)).toHaveTextContent(
      'Reject all 2 of 3?',
    );

    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(stageDecision).not.toHaveBeenCalled();
    expect(screen.queryByText('Reject all 2 of 3?')).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Reject all' }));
    fireEvent.click(screen.getByRole('button', { name: 'Confirm' }));

    await waitFor(() => {
      expect(stageDecision).toHaveBeenCalledWith('sari-1', 'rejected');
      expect(stageDecision).toHaveBeenCalledWith('sari-2', 'rejected');
    });
    expect(stageDecision).toHaveBeenCalledTimes(2);
    expect(stageDecision).not.toHaveBeenCalledWith('sari-3', 'rejected');
  });
});

describe('BulkActions skipped suggestions', () => {
  it('reports the number of skipped overlapping suggestions after a confirmed accept', async () => {
    const stageDecision = vi.fn();
    render(
      <BulkActions
        threads={[
          thread('sari-1', { kind: 'suggestion', start: 0, end: 5 }),
          thread('sari-2', { kind: 'suggestion', start: 3, end: 8 }),
          thread('sari-3', { kind: 'suggestion', start: 10, end: 12 }),
        ]}
        onDecide={stageDecision}
        viewer="budi"
        canPush
      />,
    );

    fireEvent.click(screen.getByRole('button', { name: 'Accept all' }));
    expect(screen.getByText(/Accept all/)).toHaveTextContent(
      'Accept all 2 of 3?',
    );
    fireEvent.click(screen.getByRole('button', { name: 'Confirm' }));

    await waitFor(() => {
      expect(stageDecision).toHaveBeenCalledWith('sari-1', 'accepted');
      expect(stageDecision).toHaveBeenCalledWith('sari-3', 'accepted');
    });
    expect(stageDecision).not.toHaveBeenCalledWith('sari-2', 'accepted');
    expect(await screen.findByRole('status')).toHaveTextContent(
      'Skipped 1 overlapping suggestion',
    );
  });
});
