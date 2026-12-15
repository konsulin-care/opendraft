/**
 * Storybook catalog entries for {@link ConflictCard}.
 *
 * The unresolved story shows both sides of a realistic hunk; the resolved
 * stories show the collapsed result of the chosen side.
 */

import type { Meta, StoryObj } from '@storybook/react';
import type { ConflictHunk } from '@opendraft/manuscript';
import type { RemoteAuthor } from '../../conflicts/session-store';
import { ConflictCard } from './ConflictCard';

const HUNK: ConflictHunk = {
  id: 'hunk-intro-opening',
  path: 'manuscripts/demo/blocks/_intro.qmd',
  base: 'OpenDraft keeps your manuscript in a repository you control.',
  local: 'OpenDraft keeps your manuscript in a Git repository you own.',
  remote: 'OpenDraft stores your manuscript in a repository you control.',
};

const AUTHOR: RemoteAuthor = {
  name: 'demo-contributor',
  timestamp: new Date(Date.now() - 2 * 60 * 60 * 1000).toISOString(),
};

const meta = {
  title: 'Conflicts/ConflictCard',
  component: ConflictCard,
  parameters: { layout: 'padded' },
  args: {
    author: AUTHOR,
    decision: null,
    onResolve: () => undefined,
  },
} satisfies Meta<typeof ConflictCard>;

export default meta;

type Story = StoryObj<typeof meta>;

/** An undecided hunk showing both the local and remote text. */
export const Unresolved: Story = {
  args: { hunk: HUNK },
};

/** A hunk resolved by keeping the local side. */
export const ResolvedLocal: Story = {
  args: { hunk: HUNK, decision: { kind: 'local' } },
};

/** A hunk resolved by taking the remote side. */
export const ResolvedRemote: Story = {
  args: { hunk: HUNK, decision: { kind: 'remote' } },
};

/** A hunk resolved with a hand-combined text. */
export const ResolvedCombined: Story = {
  args: {
    hunk: HUNK,
    decision: {
      kind: 'combined',
      text: 'OpenDraft keeps your manuscript in a Git repository you control.',
    },
  },
};

/** A hunk whose local side was deleted. */
export const LocallyDeleted: Story = {
  args: { hunk: { ...HUNK, local: null } },
};
