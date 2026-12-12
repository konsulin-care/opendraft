/**
 * Shared review-sidebar store for the floating comments chip, the fixed right
 * sidebar and every surface that opens it.
 *
 * The state lives in a tiny module-level external store so the chip, the
 * sidebar and callers outside the manuscript view agree on one open state,
 * one focused thread and one pending comment.
 */

import { useSyncExternalStore } from 'react';
import type { CapturedAnchor } from '@opendraft/review';
import { NARROW_QUERY, useMediaQuery } from '../hooks/use-media-query';

/** Width of the open review sidebar overlay on wide screens. */
export const REVIEW_SIDEBAR_WIDTH = '20rem';

/** A comment waiting for its text, published by a comment entry surface. */
export interface PendingComment {
  /** Manuscript-relative file the comment belongs to. */
  file: string;
  /** Captured text anchor, or null for a block-level fallback comment. */
  anchor: CapturedAnchor | null;
  /** True when the selection could not be anchored and the comment is block-level. */
  fallback: boolean;
  /** Editor offsets of the pending range, when the selection was anchorable. */
  range?: { from: number; to: number };
}

/** State and actions returned by {@link useReviewSidebar}. */
export interface ReviewSidebarState {
  /** Whether the right review sidebar is open. */
  open: boolean;
  /** The pending comment, or null when none is being composed. */
  pending: PendingComment | null;
  /** Replace the open state. */
  setReviewSidebarOpen: (open: boolean) => void;
  /** Open the sidebar without changing anything else. */
  openReviewSidebar: () => void;
  /** Close the sidebar without changing anything else. */
  closeReviewSidebar: () => void;
  /** Publish a pending comment and open the sidebar. */
  requestComment: (pending: PendingComment) => void;
  /** Drop the pending comment. */
  clearPendingComment: () => void;
}

interface Snapshot {
  open: boolean;
  pending: PendingComment | null;
  present: boolean;
}

let currentOpen = false;
let currentPending: PendingComment | null = null;
let currentPresent = false;
let snapshot: Snapshot = { open: false, pending: null, present: false };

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
 * Rebuild the stable snapshot object after a change.
 *
 * @returns Nothing.
 */
function publish(): void {
  snapshot = { open: currentOpen, pending: currentPending, present: currentPresent };
  emit();
}

/**
 * Read the current snapshot for {@link useSyncExternalStore}.
 *
 * @returns The shared open state and pending comment.
 */
function getSnapshot(): Snapshot {
  return snapshot;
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
 * Read the pending comment without subscribing.
 *
 * @returns The pending comment, or null when none is being composed.
 */
export function pendingComment(): PendingComment | null {
  return currentPending;
}

/**
 * Read whether a review sidebar surface is currently mounted.
 *
 * @returns True while a manuscript view hosts the sidebar.
 */
export function sidebarPresent(): boolean {
  return currentPresent;
}

/**
 * Record whether a review sidebar surface is currently mounted.
 *
 * The header inset reads this so a stale open flag from a previous route
 * never shifts the header while no sidebar is on screen.
 *
 * @param value - Whether a sidebar surface is mounted.
 * @returns Nothing.
 */
export function setReviewSidebarPresence(value: boolean): void {
  if (value === currentPresent) {
    return;
  }
  currentPresent = value;
  publish();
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
  publish();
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
 * Publish the pending comment and open the sidebar on it.
 *
 * Replaces any previous pending comment.
 *
 * @param pending - Comment awaiting its text.
 * @returns Nothing.
 */
export function requestComment(pending: PendingComment): void {
  currentPending = pending;
  currentOpen = true;
  publish();
}

/**
 * Drop the pending comment without touching the open state.
 *
 * @returns Nothing.
 */
export function clearPendingComment(): void {
  if (currentPending === null) {
    return;
  }
  currentPending = null;
  publish();
}

/**
 * Restore the initial store state. Test helper only.
 *
 * @returns Nothing.
 */
export function resetReviewSidebar(): void {
  currentOpen = false;
  currentPending = null;
  currentPresent = false;
  publish();
}

/**
 * Subscribe to the shared review-sidebar state and its actions.
 *
 * @returns Current open state, pending comment plus the actions the chip and sidebar use.
 */
export function useReviewSidebar(): ReviewSidebarState {
  const current = useSyncExternalStore(subscribe, getSnapshot, getSnapshot);

  return {
    open: current.open,
    pending: current.pending,
    setReviewSidebarOpen,
    openReviewSidebar,
    closeReviewSidebar,
    requestComment,
    clearPendingComment,
  };
}

/**
 * Read the right edge inset the header must reserve for the open sidebar.
 *
 * The inset only applies while the overlay is open, a sidebar surface is
 * mounted and the viewport is wide; a narrow viewport shows a full-width
 * overlay and leaves the header alone.
 *
 * @returns The sidebar width, or undefined when no inset applies.
 */
export function useReviewSidebarOverlayInset(): string | undefined {
  const narrow = useMediaQuery(NARROW_QUERY);
  const current = useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
  return current.open && current.present && !narrow ? REVIEW_SIDEBAR_WIDTH : undefined;
}
