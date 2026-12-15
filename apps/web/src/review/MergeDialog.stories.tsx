/**
 * Storybook catalog entries for {@link MergeDialog}.
 *
 * One story per merge outcome: a merge that lands, a repository whose settings
 * block merge commits, and a proposal whose head moved under the reviewer. The
 * outcome-specific stories carry a fetch double that answers the BFF like the
 * Go handler, so a portable-stories test can click Merge and read the message.
 */

import type { Meta, StoryObj } from '@storybook/react';
import type { Thread } from '@opendraft/review';

import type { Proposal } from '../github/bff-review';
import { MergeDialog } from './MergeDialog';

/** Head sha the reviewer saw. */
const PROPOSAL_HEAD = 'a'.repeat(40);

/** Merge commit sha returned by a successful merge. */
const MERGE_SHA = 'b'.repeat(40);

/** Proposal shown in every story. */
const PROPOSAL: Proposal = {
  number: 7,
  title: 'Review session for intro',
  author: 'demo-contributor',
  headRef: 'od-demo-contributor/review-20260101-120000',
  headLabel: 'demo-contributor:od-demo-contributor/review-20260101-120000',
  headSha: PROPOSAL_HEAD,
  url: 'https://github.example/demo-lab/citizen-science/pull/7',
};

/** An open thread on the proposal. */
const OPEN_THREAD: Thread = {
  id: 'maintainer-1',
  author: 'demo-maintainer',
  kind: 'comment',
  base: PROPOSAL_HEAD,
  at: '2026-11-27T10:15:00Z',
  state: 'open',
  replies: [],
};

/**
 * Build a fetch double that answers the merge endpoint like the BFF.
 * @param body - JSON body of the answer.
 * @param status - HTTP status of the answer.
 * @returns A fetch implementation returning the given answer.
 */
function mergeFetchDouble(body: unknown, status = 200): typeof fetch {
  return (async () => ({
    ok: status >= 200 && status < 300,
    status,
    json: async () => body,
  })) as unknown as typeof fetch;
}

const meta = {
  title: 'Review/MergeDialog',
  component: MergeDialog,
  parameters: { layout: 'centered' },
  args: {
    owner: 'demo-lab',
    repo: 'citizen-science',
    proposal: PROPOSAL,
    commitShas: [PROPOSAL_HEAD],
    threads: [OPEN_THREAD],
    onClose: () => undefined,
    onMerged: () => undefined,
    fetchFn: mergeFetchDouble({ merged: true, sha: MERGE_SHA }),
  },
} satisfies Meta<typeof MergeDialog>;

export default meta;

type Story = StoryObj<typeof meta>;

/** Merge succeeds and the dialog closes with the merge commit. */
export const Merged: Story = {};

/** The project settings block merge commits. */
export const NotMergeable: Story = {
  args: {
    threads: [],
    fetchFn: mergeFetchDouble({ error: 'not_mergeable' }, 409),
  },
};

/** The proposal head moved since the reviewer opened it. */
export const HeadMoved: Story = {
  args: {
    threads: [],
    fetchFn: mergeFetchDouble({ error: 'head_moved' }, 409),
  },
};
