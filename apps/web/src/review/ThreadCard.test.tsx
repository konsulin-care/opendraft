// @vitest-environment jsdom
/**
 * ThreadCard tests: shown content, decision buttons allowed by policy, and
 * the outdated anchor warning.
 */
import type { Thread } from '@opendraft/review';
import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { MemoryWorkspace } from '@opendraft/workspace';

import { createMemoryDraftStorage } from './draft-store';
import { ReviewProvider } from './review-context';
import { ThreadCard } from './ThreadCard';
import type { ReviewerSession } from './author-avatar';
import type { ViewThread } from './thread-view';

/** Base commit SHA shared by fixtures. */
const BASE = 'a'.repeat(40);

/** Signed-in reviewer used by identity fixtures. */
const REVIEWER: ReviewerSession = { login: 'octocat', id: 583231, name: 'The Octocat' };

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
  from?: string;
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
  if (spec.from !== undefined) result.from = spec.from;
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
    expect(screen.queryByTestId('thread-state')).not.toBeInTheDocument();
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

describe('ThreadCard identity and state', () => {
  it('shows the reviewer avatar and display name without the state badge', () => {
    render(
      <ThreadCard
        thread={thread({ author: 'octocat', comment: 'Fix the typo' })}
        viewer="octocat"
        canPush
        reviewer={REVIEWER}
      />,
    );

    expect(screen.getByTestId('thread-author')).toHaveTextContent('The Octocat');
    expect(screen.getByRole('img', { name: 'The Octocat' })).toHaveAttribute(
      'src',
      'https://avatars.githubusercontent.com/u/583231?s=24',
    );
    expect(screen.queryByTestId('thread-state')).not.toBeInTheDocument();
  });

  it('exposes the state and state stripe on the card root', () => {
    render(
      <ThreadCard
        thread={thread({ state: 'rejected', author: 'sari', comment: 'No' })}
        viewer="budi"
        canPush
      />,
    );

    const card = screen.getByTestId('thread-card');
    expect(card).toHaveAttribute('data-state', 'rejected');
    expect(card.className).toMatch(/border-l-red-600/);
    expect(card.className).toMatch(/opacity-60/);
    expect(screen.getByTestId('thread-author').className).toMatch(/text-gray-400/);
  });

  it('keeps an open card active without the dimmed treatment', () => {
    render(<ThreadCard thread={thread({ comment: 'Still open' })} viewer="budi" canPush />);

    const card = screen.getByTestId('thread-card');
    expect(card).toHaveAttribute('data-state', 'open');
    expect(card.className).toMatch(/border-l-amber-500/);
    expect(card.className).not.toMatch(/opacity-60/);
  });
});

describe('ThreadCard transcription attribution', () => {
  it('attributes a transcribed thread to its source and names the transcriber', () => {
    render(
      <ThreadCard
        thread={thread({ author: 'budi', from: 'Dr. Sari', comment: 'Please rephrase.' })}
        viewer="budi"
        canPush
      />,
    );

    expect(screen.getByTestId('thread-author')).toHaveTextContent(
      'Dr. Sari (transcribed by budi)',
    );
  });

  it('keeps the plain author label when the thread has no source', () => {
    render(<ThreadCard thread={thread({ author: 'budi' })} viewer="budi" canPush />);

    expect(screen.getByTestId('thread-author')).toHaveTextContent('budi');
    expect(screen.getByTestId('thread-author')).not.toHaveTextContent('transcribed by');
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

describe('ThreadCard read-only context', () => {
  it('renders no Accept, Reject or Resolve controls inside a read-only review context', () => {
    render(
      <ReviewProvider
        workspace={new MemoryWorkspace()}
        manuscriptDir="manuscripts/thread-card"
        login="sari"
        canPush
        storage={createMemoryDraftStorage()}
        readOnly
      >
        <ThreadCard
          thread={thread({ author: 'budi', kind: 'suggestion', exact: 'old', replace: 'new' })}
          viewer="sari"
          canPush
        />
        <ThreadCard thread={thread({ author: 'budi', comment: 'Fix this.' })} viewer="budi" canPush={false} />
      </ReviewProvider>,
    );

    expect(screen.queryByRole('button', { name: 'Accept' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Reject' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Resolve' })).not.toBeInTheDocument();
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
