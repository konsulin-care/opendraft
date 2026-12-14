/**
 * Lazy module handle for the merge-conflict view. Both the lazy component in
 * the editor area and the prefetch effect load through this module so the
 * prefetch is one cached import and is directly assertable in tests.
 */
import type { ComponentType } from 'react';

/** Module shape of the conflict view chunk. */
interface ConflictFileViewModule {
  /** Renders the merged view of one conflicted file. */
  ConflictFileView: ComponentType<{ path: string }>;
}

/** Cached import of the conflict view chunk. */
let modulePromise: Promise<ConflictFileViewModule> | undefined;

/**
 * Import the conflict file view chunk, evaluating it at most once.
 *
 * @returns The conflict view module.
 */
export function loadConflictFileView(): Promise<ConflictFileViewModule> {
  modulePromise ??= import('./ConflictFileView');
  return modulePromise;
}

/**
 * Prefetch the conflict file view so the lazy boundary renders without a
 * fallback frame when a merge appears.
 *
 * @returns Promise resolved once the conflict view module has been evaluated.
 */
export function preloadConflictFileView(): Promise<void> {
  return loadConflictFileView().then(() => undefined);
}
