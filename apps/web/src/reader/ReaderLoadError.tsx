/** Rendered load errors for the anonymous public reader. */

import { loginUrl } from '../github/bff-client';
import { NotFoundError, RateLimitedError } from './github-public';

/** Props for {@link ReaderLoadError}. */
export interface ReaderLoadErrorProps {
  /** Error thrown while loading the repository. */
  error: unknown;
  /** Reader path used as the sign-in return target. */
  returnTo: string;
}

/**
 * Format a reset moment as local 24-hour `HH:MM`.
 *
 * @param resetAt - Moment the rate limit resets.
 * @returns The zero-padded local time.
 */
function formatResetTime(resetAt: Date): string {
  const hours = String(resetAt.getHours()).padStart(2, '0');
  const minutes = String(resetAt.getMinutes()).padStart(2, '0');
  return `${hours}:${minutes}`;
}

/**
 * Build the rate-limit message, adding the reset time when known.
 *
 * @param resetAt - Optional moment the rate limit resets.
 * @returns The user-facing rate-limit sentence.
 */
function rateLimitMessage(resetAt: Date | undefined): string {
  const base = 'GitHub rate limit reached. Sign in for higher limits';
  return resetAt === undefined
    ? `${base}.`
    : `${base} or try again after ${formatResetTime(resetAt)}.`;
}

/**
 * Render the rate-limit, not-found or generic load error.
 *
 * @param props - See {@link ReaderLoadErrorProps}.
 * @returns The error UI for the given load failure.
 */
export function ReaderLoadError({ error, returnTo }: ReaderLoadErrorProps) {
  if (error instanceof RateLimitedError) {
    return (
      <section className="flex flex-col gap-2 rounded-md border border-outline p-4">
        <p className="text-sm text-black">{rateLimitMessage(error.resetAt)}</p>
        <a href={loginUrl(returnTo)} className="text-sm font-medium text-inline-code underline">
          Sign in for higher limits
        </a>
      </section>
    );
  }
  if (error instanceof NotFoundError) {
    return <p className="text-sm text-black">Repository not found or private.</p>;
  }
  return (
    <p role="alert" className="text-sm text-error">
      {error instanceof Error ? error.message : String(error)}
    </p>
  );
}

export default ReaderLoadError;
