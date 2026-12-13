/**
 * Storybook catalog entries for {@link RoundBar}.
 *
 * The bar hosts the transcription attribution strip and renders nothing while
 * no transcription source is staged. The stories mount the bar inside a
 * {@link ReviewProvider} backed by an in-memory workspace, so the catalog needs
 * no repository.
 */

import { useEffect } from 'react';

import type { Meta, StoryObj } from '@storybook/react';
import type { WorkspaceAdapter } from '@opendraft/workspace';

import type { DraftStorage } from './draft-store';
import { ReviewProvider, useReviewContext } from './review-context';
import { RoundBar } from './RoundBar';

/** Workspace adapter without files, so no review session is loaded. */
const EMPTY_WORKSPACE: WorkspaceAdapter = {
  readFile: async () => null,
  writeFile: async () => undefined,
  deleteFile: async () => undefined,
  listFiles: async () => [],
  listAll: async () => [],
};

/** Draft values staged by the stories, kept per page load. */
const DRAFTS = new Map<string, string>();

/** In-memory draft storage of the catalog. */
const MEMORY_STORAGE: DraftStorage = {
  get: async (key) => DRAFTS.get(key) ?? null,
  set: async (key, value) => {
    DRAFTS.set(key, value);
  },
  delete: async (key) => {
    DRAFTS.delete(key);
  },
};

/** Provider options shared by the stories. */
const REVIEW_OPTIONS = {
  workspace: EMPTY_WORKSPACE,
  manuscriptDir: 'manuscripts/citizen-science',
  login: 'demo-maintainer',
  canPush: true,
  storage: MEMORY_STORAGE,
};

/**
 * Stage a transcription source and render the bar that reads it.
 * @param props - Name the feedback is transcribed from.
 * @returns The bar inside the surrounding provider.
 */
function TranscribingBar({ from }: { from: string }) {
  const review = useReviewContext();

  useEffect(() => {
    if (review.sessionMeta.from !== from) review.setSessionMeta({ from });
  });

  return <RoundBar />;
}

const meta = {
  title: 'Review/RoundBar',
  component: RoundBar,
  parameters: { layout: 'padded' },
  decorators: [
    (Story) => (
      <ReviewProvider {...REVIEW_OPTIONS}>
        <Story />
      </ReviewProvider>
    ),
  ],
} satisfies Meta<typeof RoundBar>;

export default meta;

type Story = StoryObj<typeof meta>;

/** The bar renders nothing while no transcription source is staged. */
export const Idle: Story = {};

/** The bar shows the attribution strip of the transcribing mode. */
export const Transcribing: Story = {
  render: () => <TranscribingBar from="Abua" />,
};
