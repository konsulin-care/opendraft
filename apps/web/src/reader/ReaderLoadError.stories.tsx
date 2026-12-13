/**
 * Storybook catalog entries for {@link ReaderLoadError}.
 *
 * The component distinguishes three load failures: a rate-limited GitHub API
 * (with and without a known reset time), a missing or private repository and a
 * generic error. Each state has its own story.
 */

import type { Meta, StoryObj } from '@storybook/react';

import { NotFoundError, RateLimitedError } from './github-public';
import { ReaderLoadError } from './ReaderLoadError';

const meta = {
  title: 'Reader/ReaderLoadError',
  component: ReaderLoadError,
  parameters: { layout: 'padded' },
  args: {
    error: new RateLimitedError(),
    returnTo: '/demo-lab/citizen-science',
  },
} satisfies Meta<typeof ReaderLoadError>;

export default meta;

type Story = StoryObj<typeof meta>;

/** The rate limit resets at a known moment. */
export const RateLimited: Story = {
  args: {
    error: new RateLimitedError(undefined, new Date(2026, 0, 15, 14, 5, 0)),
  },
};

/** The rate limit is reached without a known reset time. */
export const RateLimitedWithoutReset: Story = {
  args: { error: new RateLimitedError() },
};

/** The repository is missing or private. */
export const NotFound: Story = {
  args: { error: new NotFoundError() },
};

/** Any other error is shown with its message. */
export const Generic: Story = {
  args: { error: new Error('The repository could not be read.') },
};
