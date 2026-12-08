// @vitest-environment jsdom
/**
 * MergeDialog tests: the proposal title, the open-thread warning, merging with
 * the head sha the user viewed, and the head-moved and not-mergeable messages
 * that keep the dialog open.
 */
import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';

import type { Thread } from '@opendraft/review';

import type { Proposal } from '../github/bff-review';
import { MergeDialog } from './MergeDialog';

const HEAD = 'a'.repeat(40);
const MERGE = 'b'.repeat(40);
const OTHER = 'c'.repeat(40);

const PROPOSAL: Proposal = {
  number: 7,
  title: 'Review session for intro',
  author: 'ada',
  headRef: 'od-ada/review-20260101-120000',
  headLabel: 'ada:od-ada/review-20260101-120000',
  headSha: HEAD,
  url: 'https://github.example/octocat/draft/pull/7',
};

/** Build a folded thread with a base sha and state. */
function thread(id: string, base: string, state: Thread['state']): Thread {
  return {
    id,
    author: 'budi',
    kind: 'comment',
    base,
    at: '2026-11-27T10:15:00Z',
    state,
    replies: [],
  };
}

/** Build a reply whose decision waits for the merge. */
function pendingReply(): Thread['replies'][number] {
  return {
    author: 'sari',
    decision: 'accepted',
    at: '2026-11-27T11:00:00Z',
    applied: false,
    pending: true,
  };
}

/** Build a fetch double answering one status and body. */
function fetchDouble(body: unknown, status = 200): typeof fetch {
  return vi.fn(async () => ({
    ok: status >= 200 && status < 300,
    status,
    json: async () => body,
  })) as unknown as typeof fetch;
}

/** Render the dialog with sensible defaults. */
function renderDialog(overrides: Partial<Parameters<typeof MergeDialog>[0]> = {}) {
  const onClose = vi.fn();
  const onMerged = vi.fn();
  const fetchFn = fetchDouble({ merged: true, sha: MERGE });
  render(
    <MergeDialog
      owner="octocat"
      repo="draft"
      proposal={PROPOSAL}
      commitShas={[HEAD]}
      threads={[]}
      onClose={onClose}
      onMerged={onMerged}
      fetchFn={fetchFn}
      {...overrides}
    />,
  );
  return { onClose, onMerged, fetchFn };
}

describe('MergeDialog proposal', () => {
  it('shows the proposal title and warns about the open threads of the proposal', () => {
    renderDialog({
      threads: [
        thread('budi-1', HEAD, 'open'),
        thread('budi-2', HEAD, 'open'),
        thread('budi-3', HEAD, 'resolved'),
        thread('budi-4', OTHER, 'open'),
      ],
    });

    expect(screen.getByTestId('merge-dialog-title')).toHaveTextContent(
      'Review session for intro',
    );
    expect(screen.getByTestId('merge-dialog-open-threads')).toHaveTextContent(
      '2 open threads on this proposal',
    );
  });

  it('omits the warning when the proposal has no open thread', () => {
    renderDialog({ threads: [thread('budi-1', HEAD, 'resolved')] });

    expect(screen.queryByTestId('merge-dialog-open-threads')).not.toBeInTheDocument();
  });

  it('warns about the pending decisions that take effect on merge', () => {
    renderDialog({
      threads: [
        { ...thread('budi-1', HEAD, 'open'), replies: [pendingReply()] },
        { ...thread('budi-2', HEAD, 'open'), replies: [pendingReply()] },
        { ...thread('budi-3', OTHER, 'open'), replies: [pendingReply()] },
      ],
    });

    expect(screen.getByTestId('merge-dialog-pending-decisions')).toHaveTextContent(
      '2 decisions take effect on merge',
    );
  });

  it('omits the pending decision notice when there are none', () => {
    renderDialog({ threads: [thread('budi-1', HEAD, 'open')] });

    expect(screen.queryByTestId('merge-dialog-pending-decisions')).not.toBeInTheDocument();
  });
});

describe('MergeDialog merge', () => {
  it('merges with the head sha the user viewed and closes after success', async () => {
    const { onClose, onMerged, fetchFn } = renderDialog();

    fireEvent.click(screen.getByTestId('merge-dialog-merge'));

    await waitFor(() => expect(onMerged).toHaveBeenCalledWith(MERGE));
    expect(fetchFn).toHaveBeenCalledWith('/@api/repos/octocat/draft/pulls/7/merge', {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ sha: HEAD }),
    });
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('shows the head-moved message instead of closing', async () => {
    const { onClose, onMerged } = renderDialog({ fetchFn: fetchDouble({ error: 'head_moved' }, 409) });

    fireEvent.click(screen.getByTestId('merge-dialog-merge'));

    expect(await screen.findByTestId('merge-dialog-error')).toHaveTextContent(
      'New changes arrived, review them first',
    );
    expect(onMerged).not.toHaveBeenCalled();
    expect(onClose).not.toHaveBeenCalled();
  });

  it('shows the not-mergeable message instead of closing', async () => {
    const { onClose, onMerged } = renderDialog({
      fetchFn: fetchDouble({ error: 'not_mergeable' }, 409),
    });

    fireEvent.click(screen.getByTestId('merge-dialog-merge'));

    expect(await screen.findByTestId('merge-dialog-error')).toHaveTextContent(
      "This project's settings block merging. Ask the owner to allow merge commits.",
    );
    expect(onMerged).not.toHaveBeenCalled();
    expect(onClose).not.toHaveBeenCalled();
  });
});
