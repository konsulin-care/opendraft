/**
 * Storybook catalog entries for {@link DetailsPanel}.
 *
 * The panel lists where a manuscript lives, the local draft branch and the
 * autosave status beside the review mode controls. The stories show a GitHub
 * project with a pending draft and a device-only project.
 */

import type { Meta, StoryObj } from '@storybook/react';

import type { ProjectSource, ProjectSourceGitHub } from '@opendraft/workspace';
import type { HeaderStatus } from '../../hooks/draft-header-status';
import { DetailsPanel } from './DetailsPanel';
import type { DetailsPanelProps } from './DetailsPanel';

const GITHUB: ProjectSourceGitHub = {
  kind: 'github',
  owner: 'demo-lab',
  repo: 'citizen-science',
  branch: 'draft/alpha',
  upstream: { owner: 'demo-lab', repo: 'citizen-science', defaultBranch: 'main' },
  private: false,
  pushed: true,
  syncedSha: 'a'.repeat(40),
  digest: {},
  pullNumber: 12,
};

const LOCAL: ProjectSource = { kind: 'local' };

const STATUS: HeaderStatus = {
  draftLabel: 'Draft · 1 save waiting to upload',
  branch: 'draft/alpha',
  pullRequestUrl: 'https://github.com/demo-lab/citizen-science/pull/12',
  notice: null,
  attention: false,
};

const HANDLERS = {
  onClose: () => undefined,
  onRename: () => undefined,
  onOpenPicker: () => undefined,
};

const meta = {
  title: 'Editor/Header/DetailsPanel',
  component: DetailsPanel,
  parameters: { layout: 'fullscreen' },
  args: {
    id: 'manuscript-details',
    name: 'Introduction',
    source: GITHUB,
    saveStatus: 'saved',
    status: STATUS,
    ...HANDLERS,
  },
} satisfies Meta<typeof DetailsPanel>;

export default meta;

type Story = StoryObj<typeof meta>;

/** A GitHub project with a linked draft and its pull request. */
export const GithubDraft: Story = {};

/** A device-only project without a branch, remote or suggestion link. */
export const LocalProject: Story = {
  args: {
    source: LOCAL,
    status: { draftLabel: 'Draft', attention: false },
  } satisfies Partial<DetailsPanelProps>,
};

/** A manuscript whose name is not editable yet. */
export const UnnamedManuscript: Story = {
  args: { name: undefined },
} satisfies Story;
