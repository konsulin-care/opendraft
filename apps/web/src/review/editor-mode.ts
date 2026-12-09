/**
 * Shared review mode store for the header, keyboard bar, details panel and
 * editors.
 *
 * The mode is held in a tiny module-level external store so every surface
 * subscribes to the same value through {@link useEditorMode}. The store is
 * deliberately independent of React context: the editor, the reader and the
 * mobile keyboard bar live in different subtrees that must agree on one mode.
 */

import { useSyncExternalStore } from 'react';

/** Review mode of the current surface. */
export type EditorMode = 'editing' | 'suggesting' | 'commenting' | 'reading';

/** Surface that asks for its default mode. */
export interface DefaultModeOptions {
  /** Editor (own draft) or read-only reader. */
  surface: 'editor' | 'reader';
  /** Whether the current user may push to the repository. */
  canPush: boolean;
}

/** State and actions returned by {@link useEditorMode}. */
export interface EditorModeState {
  /** Current mode shared by every subscriber. */
  mode: EditorMode;
  /** Replace the mode. */
  setMode: (mode: EditorMode) => void;
  /** Flip between editing and suggesting. */
  toggleMode: () => void;
  /** Whether review highlights and bubbles are visible. */
  showComments: boolean;
  /** Show or hide all review comments. */
  setShowComments: (value: boolean) => void;
  /** Base file texts a diff view renders against, or null when inactive. */
  diffBase: Map<string, string> | null;
  /** Start a diff view against the given base texts. */
  setDiffBase: (base: Map<string, string>) => void;
  /** Stop the diff view and drop the base texts. */
  clearDiffBase: () => void;
}

let currentMode: EditorMode = 'editing';
let currentShowComments = true;
let currentDiffBase: Map<string, string> | null = null;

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
 * Read the current mode snapshot.
 *
 * @returns The shared mode.
 */
function getMode(): EditorMode {
  return currentMode;
}

/**
 * Read the current show-comments snapshot.
 *
 * @returns Whether comments are visible.
 */
function getShowComments(): boolean {
  return currentShowComments;
}

/**
 * Read the current diff base snapshot.
 *
 * @returns The base texts, or null while no diff view is active.
 */
function getDiffBase(): Map<string, string> | null {
  return currentDiffBase;
}

/**
 * Pick the mode a surface starts in.
 *
 * The editor always edits. The reader is a pure reading surface: it shows the
 * manuscript and its review comments and never suggests or comments.
 *
 * @param options - Surface and push permission of the current user.
 * @returns The default mode for that surface.
 */
export function defaultMode({ surface }: DefaultModeOptions): EditorMode {
  if (surface === 'editor') {
    return 'editing';
  }
  return 'reading';
}

/**
 * Replace the shared mode.
 *
 * @param mode - Mode every subscriber should see.
 * @returns Nothing.
 */
export function setEditorMode(mode: EditorMode): void {
  if (mode === currentMode) {
    return;
  }
  currentMode = mode;
  emit();
}

/**
 * Flip between editing and suggesting.
 *
 * Commenting is read-only, so toggling from it falls back to suggesting.
 *
 * @returns Nothing.
 */
export function toggleEditorMode(): void {
  setEditorMode(currentMode === 'editing' ? 'suggesting' : 'editing');
}

/**
 * Show or hide review comments for every subscriber.
 *
 * @param value - Whether comments should be visible.
 * @returns Nothing.
 */
export function setEditorShowComments(value: boolean): void {
  if (value === currentShowComments) {
    return;
  }
  currentShowComments = value;
  emit();
}

/**
 * Enter the reader surface: switch to the reader's default mode and make
 * review comments visible, all in a single notification.
 *
 * A reader must never inherit the editor's hidden-comments state, so the mode
 * and the visibility change are applied together before one emit.
 *
 * @returns Nothing.
 */
export function enterReaderMode(): void {
  currentMode = defaultMode({ surface: 'reader', canPush: false });
  currentShowComments = true;
  emit();
}

/**
 * Publish base texts for a diff view and notify every subscriber.
 *
 * The map is copied so later caller mutations cannot desynchronise the
 * store. Keys are workspace-relative file paths such as
 * `blocks/methods.qmd`.
 *
 * @param base - Base text per file path.
 * @returns Nothing.
 */
export function setDiffBase(base: Map<string, string>): void {
  currentDiffBase = new Map(base);
  emit();
}

/**
 * Remove the diff base so subscribers render their normal view again.
 *
 * @returns Nothing.
 */
export function clearDiffBase(): void {
  if (currentDiffBase === null) {
    return;
  }
  currentDiffBase = null;
  emit();
}

/**
 * Subscribe to the shared review mode, comment visibility and diff base.
 *
 * @returns Current mode, its setters, the show-comments switch and the diff base.
 */
export function useEditorMode(): EditorModeState {
  const mode = useSyncExternalStore(subscribe, getMode, getMode);
  const showComments = useSyncExternalStore(subscribe, getShowComments, getShowComments);
  const diffBase = useSyncExternalStore(subscribe, getDiffBase, getDiffBase);

  return {
    mode,
    setMode: setEditorMode,
    toggleMode: toggleEditorMode,
    showComments,
    setShowComments: setEditorShowComments,
    diffBase,
    setDiffBase,
    clearDiffBase,
  };
}
