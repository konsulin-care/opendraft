/**
 * Storybook catalog entries for {@link DraftStateChip}.
 *
 * The chip shows the shared review mode and marks a draft that needs attention
 * or whose last save failed. The stories cover every write mode the chip label
 * can show and every save state it can mark.
 */

import type { Meta, StoryObj } from '@storybook/react';

import type { HeaderStatus } from '../../hooks/draft-header-status';
import { setEditorMode } from '../../review/editor-mode';
import type { EditorMode } from '../../review/editor-mode';
import type { SaveStatus } from '../AppHeader';
import { DraftStateChip } from './DraftStateChip';
import type { DraftStateChipProps } from './DraftStateChip';

const STATUS: HeaderStatus = { draftLabel: 'Draft', attention: false };
const REVISION: HeaderStatus = { draftLabel: 'Revision needed', attention: true };

/**
 * Render the chip in one editor mode after selecting it in the shared store.
 *
 * @param mode - Review mode the chip should display.
 * @param props - Chip props from the story args.
 * @returns The chip in the requested mode.
 */
function renderInMode(mode: EditorMode, props: DraftStateChipProps) {
  setEditorMode(mode);
  return <DraftStateChip {...props} />;
}

/**
 * Render the chip in one save state without attention.
 *
 * @param saveStatus - Autosave state the chip should mark.
 * @param props - Chip props from the story args.
 * @returns The chip in the requested save state.
 */
function renderWithSave(saveStatus: SaveStatus, props: DraftStateChipProps) {
  return renderInMode('editing', { ...props, saveStatus });
}

const meta = {
  title: 'Editor/Header/DraftStateChip',
  component: DraftStateChip,
  parameters: { layout: 'padded' },
  args: { status: STATUS, saveStatus: 'saved' },
} satisfies Meta<typeof DraftStateChip>;

export default meta;

type Story = StoryObj<typeof meta>;

/** The chip in Editing mode, the default draft state. */
export const Editing: Story = {
  render: (args) => renderInMode('editing', args),
};

/** The chip in Suggesting mode. */
export const Suggesting: Story = {
  render: (args) => renderInMode('suggesting', args),
};

/** The chip in Transcribing mode. */
export const Transcribing: Story = {
  render: (args) => renderInMode('transcribing', args),
};

/** The chip after the last save succeeded. */
export const Saved: Story = {
  render: (args) => renderWithSave('saved', args),
};

/** The chip while an autosave is in flight. */
export const Saving: Story = {
  render: (args) => renderWithSave('saving', args),
};

/** The chip after the last save failed, marked with a red dot. */
export const SaveFailed: Story = {
  render: (args) => renderWithSave('error', args),
};

/** The chip of a draft that needs attention, marked with an amber dot. */
export const NeedsAttention: Story = {
  args: { status: REVISION },
  render: (args) => renderInMode('editing', args),
};
