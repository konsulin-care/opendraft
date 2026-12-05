/**
 * Shared review-sidebar store for the floating comments chip, the fixed right
 * sidebar and every surface that opens it.
 *
 * The state lives in a tiny module-level external store so the chip, the
 * sidebar and callers outside the manuscript view agree on one open state.
 * Later slices add the focused thread and the pending comment here.
 */

import { useSyncExternalStore } from 'react';

/** State and actions returned by {@link useReviewSidebar}. */
export interface ReviewSidebarState {
  /** Whether the right review sidebar is open. */
  open: boolean;
  /** Replace the open state. */
  setReviewSidebarOpen: (open: boolean) => void;
  /** Open the sidebar without changing anything else. */
  openReviewSidebar: () => void;
  /** Close the sidebar without changing anything else. */
  closeReviewSidebar: () => void;
}

let currentOpen = false;

const listeners = new Set<() => void>();

/**
 * Notify every subscriber that the store changed.
 *
 * @returns Nothing.
 */
function emit(): void {
  for (const listener of listeners) {
    listener();
  }
}

/**
 * Subscribe to store changes for {@link useSyncExternalStore}.
 *
 * @param listener - Callback invoked after every change.
 * @returns Unsubscribe function.
 */
function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/**
 * Read the current open-state snapshot.
 *
 * @returns The shared open state.
 */
function getOpen(): boolean {
  return currentOpen;
}

/**
 * Read the shared open state without subscribing.
 *
 * @returns Whether the review sidebar is open.
 */
export function open(): boolean {
  return currentOpen;
}

/**
 * Replace the shared open state.
 *
 * @param value - Whether the review sidebar should be open.
 * @returns Nothing.
 */
export function setReviewSidebarOpen(value: boolean): void {
  if (value === currentOpen) {
    return;
  }
  currentOpen = value;
  emit();
}

/**
 * Open the review sidebar.
 *
 * @returns Nothing.
 */
export function openReviewSidebar(): void {
  setReviewSidebarOpen(true);
}

/**
 * Close the review sidebar.
 *
 * @returns Nothing.
 */
export function closeReviewSidebar(): void {
  setReviewSidebarOpen(false);
}

/**
 * Restore the initial store state. Test helper only.
 *
 * @returns Nothing.
 */
export function resetReviewSidebar(): void {
  currentOpen = false;
  emit();
}

/**
 * Subscribe to the shared review-sidebar state and its actions.
 *
 * @returns Current open state plus the setters the chip and sidebar use.
 */
export function useReviewSidebar(): ReviewSidebarState {
  const isOpen = useSyncExternalStore(subscribe, getOpen, getOpen);

  return {
    open: isOpen,
    setReviewSidebarOpen,
    openReviewSidebar,
    closeReviewSidebar,
  };
}
