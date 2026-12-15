/**
 * Storybook catalog entries for {@link ApproveMergeDialog}.
 *
 * The dialog picks the next version tag of an approved round. The default
 * story has one existing version tag; the untagged story starts from an empty
 * tag list; the reviewer-notes story carries the verdicts that end up in the
 * annotated tag message.
 */

import type { Meta, StoryObj } from '@storybook/react';
import type { ReviewVerdict } from '@opendraft/review';

import { ApproveMergeDialog } from './ApproveMergeDialog';

/** Verdicts shown in the tag message of the reviewer-notes story. */
const VERDICTS: Readonly<Record<string, ReviewVerdict>> = {
  'demo-maintainer': 'approve',
  'demo-contributor': 'approve',
};

/**
 * Fetch double that fails loudly when a story renders it without interaction.
 * @returns A rejected promise naming the unexpected request.
 */
const idleFetch: typeof fetch = (async () => {
  throw new Error('ApproveMergeDialog stories render without calling fetch');
}) as unknown as typeof fetch;

const meta = {
  title: 'Review/ApproveMergeDialog',
  component: ApproveMergeDialog,
  parameters: { layout: 'centered' },
  args: {
    owner: 'demo-lab',
    repo: 'citizen-science',
    pull: 12,
    round: 2,
    tags: ['v1.2.0'],
    fetchFn: idleFetch,
    onClose: () => undefined,
    onTagged: () => undefined,
  },
} satisfies Meta<typeof ApproveMergeDialog>;

export default meta;

type Story = StoryObj<typeof meta>;

/** Approving round 2 of a project tagged v1.2.0. */
export const Default: Story = {};

/** The first round, before the project has any version tag. */
export const Untagged: Story = {
  args: { pull: 1, round: 1, tags: [] },
};

/** The tag message lists the approving reviewers. */
export const ReviewerNotes: Story = {
  args: { verdicts: VERDICTS },
};
