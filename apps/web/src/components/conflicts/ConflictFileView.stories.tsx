/**
 * Storybook catalog entries for {@link ConflictFileView}.
 *
 * Each story provides a pending merge session so the view can render the
 * merged segments of the requested path, including tagged clean segments
 * that show where auto-merged text came from.
 */

import type { Meta, StoryObj } from '@storybook/react';
import type { ConflictHunk, TreeMerge } from '@opendraft/manuscript';
import type { ConflictSession } from '../../conflicts/session-store';
import { ConflictProvider } from '../../conflicts/conflict-context';
import { ConflictFileView } from './ConflictFileView';

const PATH = 'manuscripts/demo/blocks/_intro.qmd';
const CLEAN_PATH = 'manuscripts/demo/blocks/_outro.qmd';

const HUNK: ConflictHunk = {
  id: 'hunk-intro-opening',
  path: PATH,
  base: 'OpenDraft keeps your manuscript in a repository you control.',
  local: 'OpenDraft keeps your manuscript in a Git repository you own.',
  remote: 'OpenDraft stores your manuscript in a repository you control.',
};

const MERGE: TreeMerge = {
  deleted: [],
  files: [
    {
      path: PATH,
      segments: [
        {
          kind: 'clean',
          text: '# Introduction\n\nWelcome to the demo manuscript.\n',
          origin: 'base',
        },
        {
          kind: 'clean',
          text: '\nAdded locally before the conflict.\n',
          origin: 'local',
        },
        { kind: 'conflict', hunk: HUNK },
        {
          kind: 'clean',
          text: '\nEdited on GitHub after the conflict.\n',
          origin: 'remote',
        },
        { kind: 'clean', text: '\nThe rest of the section is unchanged.\n' },
      ],
    },
    {
      path: CLEAN_PATH,
      segments: [
        {
          kind: 'clean',
          text: '# Conclusion\n\nThanks for reading.\n',
          origin: 'both',
        },
      ],
    },
  ],
};

const SESSION: ConflictSession = {
  kind: 'update',
  baseSha: '1111111111111111111111111111111111111111',
  localSha: '2222222222222222222222222222222222222222',
  remoteSha: '3333333333333333333333333333333333333333',
  branch: 'draft',
  merge: MERGE,
  authors: {
    [PATH]: [{ name: 'demo-contributor', timestamp: new Date().toISOString() }],
  },
  createdAt: new Date().toISOString(),
};

const meta = {
  title: 'Conflicts/ConflictFileView',
  component: ConflictFileView,
  parameters: { layout: 'padded' },
  decorators: [
    (Story) => (
      <ConflictProvider session={SESSION}>
        <Story />
      </ConflictProvider>
    ),
  ],
  args: { path: PATH },
} satisfies Meta<typeof ConflictFileView>;

export default meta;

type Story = StoryObj<typeof meta>;

/** A merged file with tagged clean segments around one conflict hunk. */
export const PendingMerge: Story = {};

/** A merged file with no conflict hunks renders as read-only source. */
export const CleanMerge: Story = {
  args: { path: CLEAN_PATH },
};

/** A pending merge that omits the requested path renders nothing. */
export const PathWithoutConflict: Story = {
  args: { path: 'manuscripts/demo/blocks/_missing.qmd' },
};
