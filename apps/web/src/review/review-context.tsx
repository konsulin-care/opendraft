/**
 * React context carrying the review state of one manuscript.
 *
 * The provider owns the single {@link useReview} instance; the reader, the
 * editor decorations and the margin bubbles read the same threads and staged
 * actions from it.
 */

import { createContext, useContext } from 'react';
import type { ReactNode } from 'react';

import { useReview } from './use-review';
import type { UseReviewOptions, UseReviewResult } from './use-review';

/** Props of {@link ReviewProvider}; the hook options plus the subtree. */
export interface ReviewProviderProps extends UseReviewOptions {
  /** Subtree that consumes the review state. */
  children: ReactNode;
}

const ReviewContext = createContext<UseReviewResult | null>(null);

/**
 * Provide the review state of one manuscript to its subtree.
 *
 * @param props - Hook options and the consuming subtree.
 * @returns The provider element.
 */
export function ReviewProvider({ children, ...options }: ReviewProviderProps): ReactNode {
  const review = useReview(options);
  return <ReviewContext.Provider value={review}>{children}</ReviewContext.Provider>;
}

/**
 * Read the review state of the enclosing provider.
 *
 * @returns The shared review state and actions.
 * @throws When called outside a {@link ReviewProvider}.
 */
export function useReviewContext(): UseReviewResult {
  const value = useContext(ReviewContext);
  if (value === null) {
    throw new Error('useReviewContext must be used inside a ReviewProvider');
  }
  return value;
}

/**
 * Read the review state when a provider is present.
 *
 * Used by components that also render outside the reader, such as the round
 * bar and composer previews.
 *
 * @returns The shared review state, or null outside a {@link ReviewProvider}.
 */
export function useOptionalReviewContext(): UseReviewResult | null {
  return useContext(ReviewContext);
}
