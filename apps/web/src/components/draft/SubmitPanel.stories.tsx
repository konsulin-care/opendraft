/** SubmitPanel stories: send, update and the no-changes state. */
import type { Meta, StoryObj } from '@storybook/react';
import { SubmitPanel } from './SubmitPanel';

const DRAFT = { owner: 'demo', repo: 'paper', login: 'ada', branch: 'suggest/ada/intro', pushed: true };
const noop = (): void => undefined;

const meta = {
  title: 'Review/SubmitPanel',
  component: SubmitPanel,
  args: {
    mode: 'send',
    changedPaths: ['manuscripts/main/blocks/01-intro.qmd', 'manuscripts/main/_quarto.yml'],
    checking: false,
    noChanges: false,
    onOpenFile: noop,
    onCancel: noop,
    form: { draft: DRAFT, onSubmit: noop },
  },
} satisfies Meta<typeof SubmitPanel>;

export default meta;

type Story = StoryObj<typeof meta>;

/** Submit for review. */
export const Send: Story = {};

/** Send update to an open PR. */
export const Update: Story = { args: { mode: 'update' } };

/** Nothing to submit. */
export const NoChanges: Story = { args: { mode: 'update', changedPaths: [], noChanges: true } };
