/**
 * State of the right-side Submit panel shared by Submit and Send update.
 *
 * Opening the panel loads the forkBase diff when needed and runs a full
 * (no size limit) change recheck. Closing or submitting clears the diff base.
 */

import { useCallback, useState } from 'react';
import { useEditorMode } from '../review/editor-mode';

/** Action the panel prepares. */
export type SubmitPanelMode = 'send' | 'update';

/** Options of {@link useSubmitPanel}. */
export interface SubmitPanelOptions {
  /** Whether the draft recorded a fork base to diff against. */
  hasForkBase: boolean;
  /** Whether the change diff is already loaded. */
  showingChanges: boolean;
  /** Load the forkBase diff into the editor. */
  showChanges: () => Promise<void>;
  /** Run a change recheck; resolves true/false, or null when unknown. */
  recheck: (o: { full: true }) => Promise<boolean | null>;
  /** Paths changed against the base. */
  changedPaths: string[];
}

/** State and actions returned by {@link useSubmitPanel}. */
export interface SubmitPanel {
  /** Open panel mode, or null while closed. */
  mode: SubmitPanelMode | null;
  /** Whether the full recheck runs. */
  checking: boolean;
  /** Whether the full recheck found no changes. */
  noChanges: boolean;
  /** Paths changed against the base. */
  changedPaths: string[];
  /** Open the panel for an action. */
  open: (mode: SubmitPanelMode) => void;
  /** Close the panel and clear the diff base. */
  close: () => void;
  /** Mark the action done; closes the panel and clears the diff base. */
  submitted: () => void;
}

/**
 * Hold the Submit panel state.
 *
 * @param options - Fork base state, diff loader, recheck and changed paths.
 * @returns Panel mode, recheck state and open/close/submitted actions.
 */
export function useSubmitPanel(options: SubmitPanelOptions): SubmitPanel {
  const { hasForkBase, showingChanges, showChanges, recheck, changedPaths } = options;
  const { clearDiffBase } = useEditorMode();
  const [mode, setMode] = useState<SubmitPanelMode | null>(null);
  const [checking, setChecking] = useState(false);
  const [noChanges, setNoChanges] = useState(false);
  const open = useCallback(
    (next: SubmitPanelMode): void => {
      setMode(next);
      setNoChanges(false);
      if (hasForkBase && !showingChanges) void showChanges().catch(() => undefined);
      setChecking(true);
      recheck({ full: true }).then(
        (result) => {
          setNoChanges(result === false);
          setChecking(false);
        },
        () => setChecking(false),
      );
    },
    [hasForkBase, showingChanges, showChanges, recheck],
  );
  const close = useCallback((): void => {
    clearDiffBase();
    setMode(null);
  }, [clearDiffBase]);
  return { mode, checking, noChanges, changedPaths, open, close, submitted: close };
}
