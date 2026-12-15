/**
 * Storybook catalog entries for {@link ManuscriptPicker}.
 *
 * The picker lists the manuscripts of a project, marks the open one and offers
 * a row that clears the selection. The stories show the picker with the
 * current manuscript marked and with the all-manuscripts entry.
 */

import type { Meta, StoryObj } from '@storybook/react';

import { ManuscriptPicker } from './ManuscriptPicker';
import type { ManuscriptSwitcherOption } from './ManuscriptSwitcher';

const MANUSCRIPTS: readonly ManuscriptSwitcherOption[] = [
  { id: 'intro', title: 'Introduction' },
  { id: 'methods', title: 'Methods' },
  { id: 'results', title: 'Results' },
];

const HANDLERS = {
  onPick: () => undefined,
  onClose: () => undefined,
};

const meta = {
  title: 'Editor/Header/ManuscriptPicker',
  component: ManuscriptPicker,
  parameters: { layout: 'fullscreen' },
  args: {
    manuscripts: MANUSCRIPTS,
    currentId: 'intro',
    ...HANDLERS,
  },
} satisfies Meta<typeof ManuscriptPicker>;

export default meta;

type Story = StoryObj<typeof meta>;

/** The picker with the open manuscript marked. */
export const Default: Story = {};

/** The picker with the row that selects all manuscripts. */
export const WithAllManuscripts: Story = {
  args: { onSelectAll: () => undefined },
};
