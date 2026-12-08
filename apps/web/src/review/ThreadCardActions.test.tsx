// @vitest-environment jsdom
/**
 * ThreadCardActions tests: the decision buttons offered by review policy,
 * including withdrawing an own suggestion and marking one addressed.
 */
import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';

import { ThreadCardActions } from './ThreadCardActions';
import type { ViewThread } from './thread-view';

/** Base commit SHA shared by fixtures. */
const BASE = 'a'.repeat(40);

/** Build an open suggestion thread authored by `budi`. */
function suggestion(author = 'budi'): ViewThread {
  return {
    id: 'budi-7k2f',
    author,
    kind: 'suggestion',
    base: BASE,
    at: '2026-11-27T10:00:00Z',
    state: 'open',
    exact: 'old',
    replace: 'new',
    replies: [],
  };
}

describe('ThreadCardActions lifecycle decisions', () => {
  it('offers Withdraw on the viewer own open suggestion', () => {
    const decide = vi.fn();
    render(
      <ThreadCardActions thread={suggestion()} viewer="budi" canPush={false} onDecide={decide} />,
    );

    fireEvent.click(screen.getByRole('button', { name: 'Withdraw' }));
    expect(decide).toHaveBeenCalledWith('budi-7k2f', 'withdrawn');
  });

  it('offers Mark addressed on an open suggestion when the viewer can push', () => {
    const decide = vi.fn();
    render(
      <ThreadCardActions thread={suggestion('sari')} viewer="budi" canPush onDecide={decide} />,
    );

    fireEvent.click(screen.getByRole('button', { name: 'Mark addressed' }));
    expect(decide).toHaveBeenCalledWith('budi-7k2f', 'addressed');
  });

  it('hides Withdraw from a viewer who does not own the suggestion', () => {
    render(<ThreadCardActions thread={suggestion()} viewer="sari" canPush />);

    expect(screen.queryByRole('button', { name: 'Withdraw' })).not.toBeInTheDocument();
  });

  it('hides Mark addressed from a viewer without push access', () => {
    render(<ThreadCardActions thread={suggestion('sari')} viewer="budi" canPush={false} />);

    expect(screen.queryByRole('button', { name: 'Mark addressed' })).not.toBeInTheDocument();
  });

  it('keeps the Accept and Reject labels of an open suggestion', () => {
    render(<ThreadCardActions thread={suggestion()} viewer="sari" canPush />);

    expect(screen.getByRole('button', { name: 'Accept' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Reject' })).toBeInTheDocument();
  });
});
