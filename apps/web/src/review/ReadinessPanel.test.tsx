// @vitest-environment jsdom
/**
 * ReadinessPanel tests: the latest round's facts, its revision and overdue
 * badges, and the absence of the removed verdict picker.
 */
import { describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';

import type { ReviewRound, Thread } from '@opendraft/review';

import type { ReaderRoute } from '../reader/route';

import { ReadinessPanel } from './ReadinessPanel';

/** Build a round with the fields the panel renders. */
function round(overrides: Partial<ReviewRound> = {}): ReviewRound {
  return {
    index: 2,
    path: 'reviews/sari/sari-20260101-000000.yaml',
    author: 'sari',
    base: 'a'.repeat(40),
    start: '20260101-000000',
    end: null,
    reviewers: ['budi', 'cara'],
    sessions: [],
    verdicts: {},
    awaiting: ['cara'],
    overdue: false,
    ...overrides,
  };
}

/** Build an open thread created inside the round. */
function thread(id: string, at: string): Thread {
  return {
    id,
    author: 'sari',
    kind: 'comment',
    base: 'a'.repeat(40),
    at,
    state: 'open',
    replies: [],
  };
}

describe('ReadinessPanel round facts', () => {
  it('shows the round number, opener and open-point count', () => {
    render(
      <ReadinessPanel
        round={round()}
        threads={[
          thread('sari-1', '2026-01-02T00:00:00Z'),
          thread('sari-2', '2026-01-03T00:00:00Z'),
        ]}
        onVerdict={vi.fn()}
      />,
    );

    expect(screen.getByText('Round 2')).toBeInTheDocument();
    expect(screen.getByText(/Opened by sari/)).toBeInTheDocument();
    expect(screen.getByText('2 open points')).toBeInTheDocument();
  });

  it('renders no Approve, Changes requested or Comment verdict buttons', () => {
    render(<ReadinessPanel round={round()} threads={[]} />);

    expect(screen.queryByRole('button', { name: 'Approve' })).not.toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: 'Changes requested' }),
    ).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Comment' })).not.toBeInTheDocument();
  });
});

describe('ReadinessPanel changes since last round', () => {
  const sha = 'b'.repeat(40);
  const route: ReaderRoute = { owner: 'o', repo: 'r', manuscript: 'alpha' };

  it('links to a compare of the previous round base against HEAD with the manuscript', () => {
    render(
      <ReadinessPanel
        round={round()}
        threads={[]}
        onVerdict={vi.fn()}
        route={route}
        previousBase={sha}
      />,
    );

    expect(screen.getByRole('link', { name: 'Changes since last round' })).toHaveAttribute(
      'href',
      `/o/r/compare/${sha}...HEAD?manuscript=alpha`,
    );
  });

  it('hides the link in the first round', () => {
    render(
      <ReadinessPanel round={round({ index: 1 })} threads={[]} onVerdict={vi.fn()} route={route} />,
    );

    expect(
      screen.queryByRole('link', { name: 'Changes since last round' }),
    ).not.toBeInTheDocument();
  });

  it('hides the link outside the reader', () => {
    render(
      <ReadinessPanel
        round={round()}
        threads={[]}
        onVerdict={vi.fn()}
        route={null}
        previousBase={sha}
      />,
    );

    expect(
      screen.queryByRole('link', { name: 'Changes since last round' }),
    ).not.toBeInTheDocument();
  });
});

describe('ReadinessPanel badges', () => {
  it('shows Revision needed for a changes-requested verdict and Overdue when the round is overdue', () => {
    render(
      <ReadinessPanel
        round={round({
          verdicts: { budi: 'changes-requested' },
          awaiting: ['cara'],
          overdue: true,
        })}
        threads={[]}
        onVerdict={vi.fn()}
      />,
    );

    expect(screen.getByText('Revision needed')).toBeInTheDocument();
    expect(screen.getByText('Overdue')).toBeInTheDocument();
  });
});
