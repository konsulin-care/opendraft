/**
 * Storybook catalog entries for {@link MergeBar}.
 *
 * Pending shows a merge with undecided hunks and a disabled Finish button;
 * AllResolved shows every hunk decided so Finish is enabled.
 */
import type { Meta, StoryObj } from '@storybook/react';
import type { ConflictHunk, Decisions, TreeMerge } from '@opendraft/manuscript';
import { ConflictProvider } from '../../conflicts/conflict-context';
import type { ConflictSession } from '../../conflicts/session-store';
import { MergeBar } from './MergeBar';

const ARTICLE = 'manuscripts/demo/article.qmd';

const HUNK_ONE: ConflictHunk = {
  id: 'hunk-intro',
  path: ARTICLE,
  base: 'Original intro.',
  local: 'Local intro.',
  remote: 'Remote intro.',
};

const HUNK_TWO: ConflictHunk = {
  id: 'hunk-outro',
  path: ARTICLE,
  base: 'Original outro.',
  local: 'Local outro.',
  remote: 'Remote outro.',
};

const MERGE: TreeMerge = {
  deleted: [],
  files: [
    {
      path: ARTICLE,
      segments: [
        { kind: 'conflict', hunk: HUNK_ONE },
        { kind: 'conflict', hunk: HUNK_TWO },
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
  authors: {},
  createdAt: new Date().toISOString(),
};

const ALL_DECIDED: Decisions = {
  'hunk-intro': { kind: 'local' },
  'hunk-outro': { kind: 'remote' },
};

const meta = {
  title: 'Conflicts/MergeBar',
  component: MergeBar,
  parameters: { layout: 'padded' },
  args: {
    activePath: ARTICLE,
    openFile: () => undefined,
  },
} satisfies Meta<typeof MergeBar>;

export default meta;

type Story = StoryObj<typeof meta>;

/** A pending merge with undecided hunks and Finish disabled. */
export const Pending: Story = {
  render: (args) => (
    <ConflictProvider session={SESSION} decisions={{}}>
      <MergeBar {...args} />
    </ConflictProvider>
  ),
};

/** A merge with every hunk decided so Finish is enabled. */
export const AllResolved: Story = {
  render: (args) => (
    <ConflictProvider session={SESSION} decisions={ALL_DECIDED}>
      <MergeBar {...args} />
    </ConflictProvider>
  ),
};
