/**
 * Storybook catalog entries for {@link ConflictList}.
 *
 * The stories wrap the list in a {@link ConflictProvider} because the list
 * reads the pending merge from the conflict context.
 */

import type { Meta, StoryObj } from '@storybook/react';
import type { ConflictHunk, TreeMerge } from '@opendraft/manuscript';
import type { ConflictSession } from '../../conflicts/session-store';
import { ConflictProvider } from '../../conflicts/conflict-context';
import { ConflictList } from './ConflictList';

const BLOCK_PATH = 'manuscripts/demo/blocks/_intro.qmd';
const YAML_PATH = 'manuscripts/demo/opendraft.yml';
const BIB_PATH = 'manuscripts/demo/references.bib';

/** Sides of a conflict hunk, keyed by the path that carries it. */
interface HunkSides {
  /** Text of the common ancestor. */
  base: string;
  /** Text of the local side. */
  local: string;
  /** Text of the remote side. */
  remote: string;
}

/**
 * Build a conflict hunk from its identifying and textual parts.
 *
 * @param id - Stable hunk identifier.
 * @param path - Repository path the hunk belongs to.
 * @param sides - Ancestor, local and remote text of the hunk.
 * @returns The conflict hunk consumed by the conflict UI.
 */
function hunk(id: string, path: string, sides: HunkSides): ConflictHunk {
  return { id, path, ...sides };
}

const BLOCK_HUNK = hunk('hunk-block-opening', BLOCK_PATH, {
  base: 'OpenDraft keeps your manuscript in a repository you control.',
  local: 'OpenDraft keeps your manuscript in a Git repository you own.',
  remote: 'OpenDraft stores your manuscript in a repository you control.',
});

const YAML_HUNK = hunk('hunk-yaml-title', YAML_PATH, {
  base: 'title: Demo Manuscript',
  local: 'title: Demo Manuscript (local)',
  remote: 'title: Demo Manuscript (remote)',
});

const BIB_HUNK = hunk('hunk-bib-entry', BIB_PATH, {
  base: '@book{demo, title={Demo}}',
  local: '@book{demo, title={Demo Draft}}',
  remote: '@book{demo, title={Demo Manuscript}}',
});

const MERGE: TreeMerge = {
  deleted: [],
  files: [
    {
      path: BLOCK_PATH,
      segments: [
        { kind: 'clean', text: '# Introduction\n' },
        { kind: 'conflict', hunk: BLOCK_HUNK },
      ],
    },
    { path: BIB_PATH, segments: [{ kind: 'conflict', hunk: BIB_HUNK }] },
    { path: YAML_PATH, segments: [{ kind: 'conflict', hunk: YAML_HUNK }] },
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
    [BLOCK_PATH]: [{ name: 'demo-contributor', timestamp: new Date().toISOString() }],
    [YAML_PATH]: [{ name: 'demo-maintainer', timestamp: new Date().toISOString() }],
  },
  createdAt: new Date().toISOString(),
};

const meta = {
  title: 'Conflicts/ConflictList',
  component: ConflictList,
  parameters: { layout: 'fullscreen' },
  decorators: [
    (Story) => (
      <ConflictProvider session={SESSION}>
        <Story />
      </ConflictProvider>
    ),
  ],
  args: { onJump: () => undefined },
} satisfies Meta<typeof ConflictList>;

export default meta;

type Story = StoryObj<typeof meta>;

/** A pending merge with block files and inline yml/bib cards. */
export const PendingMerge: Story = {};

/** A merge whose hunks are all decided renders nothing. */
export const NothingToResolve: Story = {
  decorators: [
    (Story) => (
      <ConflictProvider session={null}>
        <Story />
      </ConflictProvider>
    ),
  ],
};
