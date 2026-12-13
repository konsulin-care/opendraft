/**
 * Storybook catalog entries for {@link ReaderUpdateBanner}.
 *
 * The banner announces that a newer commit of the repository is available and
 * offers the refresh action that reloads the reader at that commit.
 */

import type { Meta, StoryObj } from '@storybook/react';

import { ReaderUpdateBanner } from './ReaderUpdateBanner';

const meta = {
  title: 'Reader/ReaderUpdateBanner',
  component: ReaderUpdateBanner,
  parameters: { layout: 'padded' },
  args: { onRefresh: () => undefined },
} satisfies Meta<typeof ReaderUpdateBanner>;

export default meta;

type Story = StoryObj<typeof meta>;

/** The newer-version banner with its refresh action. */
export const NewerVersionAvailable: Story = {};
