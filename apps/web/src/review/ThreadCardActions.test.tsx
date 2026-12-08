// @vitest-environment jsdom
/**
 * ThreadCardActions tests: the decision buttons offered by review policy,
 * including withdrawing an own suggestion and marking one addressed.
 */
import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { serializeSession } from '@opendraft/review';
import { MemoryWorkspace } from '@opendraft/workspace';

import { createMemoryDraftStorage } from './draft-store';
import { ReviewProvider, useOptionalReviewContext } from './review-context';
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

/** Reply fixture authored by `author`, carrying an id so it can be targeted. */
function replyThread(author = 'budi'): ViewThread {
  return {
    ...suggestion('sari'),
    replies: [
      {
        id: `${author}-r1`,
        author,
        comment: 'Reply text.',
        at: '2026-11-27T11:00:00Z',
        applied: false,
      },
    ],
  };
}

/** Manuscript directory of the provider-backed cases. */
const DIR = 'manuscripts/revise';
const SESSION_PATH = `${DIR}/_review/20261127-100000-budi.yml`;
const SESSION = serializeSession({
  schema: 'opendraft/review@1',
  base: 'a'.repeat(40),
  items: [
    {
      id: 'budi-7k2f',
      file: 'blocks/_intro.qmd',
      start: 0,
      end: 4,
      exact: 'Body',
      comment: 'Old comment.',
      at: '2026-11-27T10:00:00Z',
    },
  ],
});

/** Render the first visible thread of the provider through the live actions. */
function LiveActions({ viewer }: { viewer: string }) {
  const review = useOptionalReviewContext();
  const thread = review?.view.groups.flatMap((group) => group.threads)[0];
  if (thread === undefined) return null;
  return (
    <div data-testid="live-actions">
      <span data-testid="live-comment">{thread.comment ?? ''}</span>
      <ThreadCardActions thread={thread} viewer={viewer} canPush={false} />
    </div>
  );
}

/** Render the live actions over one session authored by the viewer. */
async function renderLive(viewer = 'budi'): Promise<void> {
  const workspace = new MemoryWorkspace();
  await workspace.writeFile(SESSION_PATH, SESSION);
  render(
    <ReviewProvider
      workspace={workspace}
      manuscriptDir={DIR}
      login={viewer}
      canPush={false}
      storage={createMemoryDraftStorage()}
      base={'a'.repeat(40)}
    >
      <LiveActions viewer={viewer} />
    </ReviewProvider>,
  );
  await waitFor(() => expect(screen.getByTestId('live-actions')).toBeInTheDocument());
}

describe('ThreadCardActions own item revision', () => {
  it('shows Edit and Retract on the viewer own thread root', () => {
    render(<ThreadCardActions thread={suggestion('budi')} viewer="budi" canPush={false} />);

    expect(screen.getByRole('button', { name: 'Edit' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Retract' })).toBeInTheDocument();
  });

  it('shows Edit and Retract on the viewer own reply', () => {
    render(<ThreadCardActions thread={replyThread('budi')} viewer="budi" canPush={false} />);

    expect(screen.getAllByRole('button', { name: 'Edit' })).toHaveLength(1);
    expect(screen.getAllByRole('button', { name: 'Retract' })).toHaveLength(1);
  });

  it('hides Edit and Retract from a viewer who owns neither root nor reply', () => {
    render(<ThreadCardActions thread={replyThread('cara')} viewer="budi" canPush={false} />);

    expect(screen.queryByRole('button', { name: 'Edit' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Retract' })).not.toBeInTheDocument();
  });

  it('saves an edit through revise and shows the edited marker after the fold', async () => {
    await renderLive();

    fireEvent.click(screen.getByRole('button', { name: 'Edit' }));
    fireEvent.change(screen.getByLabelText('Edit text'), {
      target: { value: 'New comment.' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));

    await waitFor(() => expect(screen.getByTestId('live-comment')).toHaveTextContent('New comment.'));
    expect(screen.getByTestId('thread-edited')).toHaveTextContent('edited');
  });

  it('retracts the viewer own thread and removes it from the thread view', async () => {
    await renderLive();

    fireEvent.click(screen.getByRole('button', { name: 'Retract' }));

    await waitFor(() => expect(screen.queryByTestId('live-actions')).not.toBeInTheDocument());
  });
});
