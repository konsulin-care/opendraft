/**
 * Storybook catalog entries for {@link ProposalList}.
 *
 * The list shows the review proposals of a repository. The states of the
 * review flow are represented by realistic proposal content: an open proposal
 * waiting for review, a proposal whose reviewer asked for revisions, and the
 * proposals of rounds that were merged or closed.
 */

import type { Meta, StoryObj } from '@storybook/react';

import type { Proposal } from '../github/bff-review';
import { ProposalList } from './ProposalList';

/**
 * Build a proposal with the shared repository metadata.
 * @param number - Pull request number within the repository.
 * @param title - Pull request title.
 * @param author - Login of the pull request author.
 * @returns The proposal.
 */
function proposal(number: number, title: string, author: string): Proposal {
  return {
    number,
    title,
    author,
    headRef: `od-${author}/review-2026010${number}-120000`,
    headLabel: `${author}:od-${author}/review-2026010${number}-120000`,
    headSha: String(number).repeat(40),
    url: `https://github.example/demo-lab/citizen-science/pull/${number}`,
  };
}

const meta = {
  title: 'Review/ProposalList',
  component: ProposalList,
  parameters: { layout: 'padded' },
  args: {
    owner: 'demo-lab',
    repo: 'citizen-science',
    proposals: [
      proposal(3, 'Review session for chapter two', 'demo-contributor'),
      proposal(5, 'Review session for the methods section', 'demo-maintainer'),
    ],
    onOpen: () => undefined,
  },
} satisfies Meta<typeof ProposalList>;

export default meta;

type Story = StoryObj<typeof meta>;

/** Open proposals waiting for review. */
export const Open: Story = {};

/** A proposal whose reviewer asked for revisions before another round. */
export const RevisionNeeded: Story = {
  args: {
    proposals: [
      proposal(8, 'Revision needed: review session for the introduction', 'demo-contributor'),
    ],
  },
};

/** The proposals of rounds that were merged into the default branch. */
export const Merged: Story = {
  args: {
    proposals: [proposal(9, 'Merged: round 2 review session', 'demo-contributor')],
  },
};

/** Proposals that were closed without merging. */
export const Closed: Story = {
  args: {
    proposals: [proposal(10, 'Closed: superseded review session', 'demo-outsider')],
  },
};
