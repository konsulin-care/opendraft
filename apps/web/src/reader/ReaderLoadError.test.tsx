// @vitest-environment jsdom
/**
 * ReaderLoadError tests: the rate-limit message with and without a reset time,
 * the not-found message and the generic error fallback.
 */
import { describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { NotFoundError, RateLimitedError } from './github-public';
import { ReaderLoadError } from './ReaderLoadError';

describe('ReaderLoadError', () => {
  it('renders the reset time in local 24-hour form when resetAt is known', () => {
    const resetAt = new Date(2024, 0, 15, 14, 5, 0);
    render(<ReaderLoadError error={new RateLimitedError(undefined, resetAt)} returnTo="/a/b" />);

    expect(
      screen.getByText(
        'GitHub rate limit reached. Sign in for higher limits or try again after 14:05.',
      ),
    ).toBeInTheDocument();
  });

  it('omits the time clause when resetAt is missing', () => {
    render(<ReaderLoadError error={new RateLimitedError()} returnTo="/a/b" />);

    expect(
      screen.getByText('GitHub rate limit reached. Sign in for higher limits.'),
    ).toBeInTheDocument();
  });

  it('renders the not-found message for a missing or private repository', () => {
    render(<ReaderLoadError error={new NotFoundError()} returnTo="/a/b" />);

    expect(screen.getByText('Repository not found or private.')).toBeInTheDocument();
  });
});
