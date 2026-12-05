// @vitest-environment jsdom
/**
 * ThreadCard tests: shown content, decision buttons allowed by policy, and
 * the outdated anchor warning.
 */
import type { Thread } from '@opendraft/review';
import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';

import { ThreadCard } from './ThreadCard';
import type { ViewThread } from './thread-view';

/** Base commit SHA shared by fixtures. */
const BASE = 'a'.repeat(40);

/** Fields a fixture may override. */
interface ThreadSpec {
  id?: string;
  author?: string;
  kind?: 'comment' | 'suggestion';
  exact?: string;
  comment?: string;
  replace?: string;
  state?: Thread['state'];
  outdated?: boolean;
  replies?: Thread['replies'];
}

/** Build a view thread with defaults for the fields a test does not care about. */
function thread(spec: ThreadSpec = {}): ViewThread {
  const result: ViewThread = {
    id: spec.id ?? 'budi-7k2f',
    author: spec.author ?? 'budi',
    kind: spec.kind ?? 'comment',
    base: BASE,
    at: '2026-11-27T10:00:00Z',
    state: spec.state ?? 'open',
    replies: spec.replies ?? [],
  };
  if (spec.exact !== undefined) result.exact = spec.exact;
  if (spec.comment !== undefined) result.comment = spec.comment;
  if (spec.replace !== undefined) result.replace = spec.replace;
  if (spec.outdated !== undefined) result.outdated = spec.outdated;
  return result;
}

/** Suggestion thread with a comment and one reply. */
function threadWithReply(): ViewThread {
  return thread({
    kind: 'suggestion',
    exact: 'the old sentence',
    comment: 'Please tighten this.',
    replace: 'the new sentence',
    replies: [
      {
        author: 'sari',
        comment: 'Good point.',
        at: '2026-11-28T09:00:00Z',
        applied: false,
      },
    ],
  });
}

describe('ThreadCard content', () => {
  it('shows the quote, the comment, the suggested replacement and the replies', () => {
    render(<ThreadCard thread={threadWithReply()} viewer="budi" canPush />);

    expect(screen.getByTestId('thread-quote')).toHaveTextContent('the old sentence');
    expect(screen.getByTestId('thread-replace')).toHaveTextContent('the new sentence');
    expect(screen.getByText('Please tighten this.')).toBeInTheDocument();
    expect(screen.getByText('Good point.')).toBeInTheDocument();
    expect(screen.getByTestId('thread-state')).toHaveTextContent('open');
  });

  it('renders no quote for an insertion suggestion and shows the replacement', () => {
    render(
      <ThreadCard
        thread={thread({ kind: 'suggestion', exact: '', replace: 'inserted text' })}
        viewer="budi"
        canPush
      />,
    );

    expect(screen.queryByTestId('thread-quote')).not.toBeInTheDocument();
    expect(screen.getByTestId('thread-replace')).toHaveTextContent('inserted text');
  });

  it('styles the replacement with the editor insert tint', () => {
    render(
      <ThreadCard
        thread={thread({ kind: 'suggestion', exact: 'old', replace: 'new' })}
        viewer="budi"
        canPush
      />,
    );

    const replace = screen.getByTestId('thread-replace');
    expect(replace).toHaveClass('bg-green-50', 'text-green-800', 'border-green-700');
    expect(replace).not.toHaveClass('bg-green-700');
    expect(replace).not.toHaveClass('text-white');
  });
});

describe('ThreadCard decisions', () => {
  it('shows Accept and Reject only when the viewer may decide', () => {
    const decide = vi.fn();
    render(
      <ThreadCard
        thread={thread({ author: 'budi', kind: 'suggestion', exact: 'old', replace: 'new' })}
        viewer="sari"
        canPush
        onDecide={decide}
      />,
    );

    fireEvent.click(screen.getByRole('button', { name: 'Accept' }));
    expect(decide).toHaveBeenCalledWith('budi-7k2f', 'accepted');

    fireEvent.click(screen.getByRole('button', { name: 'Reject' }));
    expect(decide).toHaveBeenCalledWith('budi-7k2f', 'rejected');
  });

  it('hides Accept and Reject from a viewer without push access', () => {
    render(
      <ThreadCard
        thread={thread({ author: 'budi', kind: 'suggestion', exact: 'old', replace: 'new' })}
        viewer="sari"
        canPush={false}
      />,
    );

    expect(screen.queryByRole('button', { name: 'Accept' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Reject' })).not.toBeInTheDocument();
  });

  it('offers Resolve on a comment to its author', () => {
    render(
      <ThreadCard thread={thread({ author: 'budi' })} viewer="budi" canPush={false} />,
    );

    expect(screen.getByRole('button', { name: 'Resolve' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Accept' })).not.toBeInTheDocument();
  });
});

describe('ThreadCard outdated anchors', () => {
  it('labels an outdated thread with Text changed since this comment', () => {
    render(
      <ThreadCard
        thread={thread({ exact: 'old', comment: 'See this.', outdated: true })}
        viewer="budi"
        canPush
      />,
    );

    expect(screen.getByText('Text changed since this comment')).toBeInTheDocument();
  });
});
