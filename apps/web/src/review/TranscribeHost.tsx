/**
 * Host of the transcribing mode inside the review provider.
 *
 * The host owns the source dialog, the save-failure alert and the shared mode
 * guard: leaving transcribing commits any staged review work first and only
 * then switches, so a transcription never drops unsaved threads.
 */

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { ReactNode, RefObject } from 'react';

import { TranscribeDialog } from './TranscribeDialog';
import { describeSaveFailure } from './ReviewSaveBar';
import { registerModeGuard, useEditorMode } from './editor-mode';
import type { EditorMode, ModeGuard } from './editor-mode';
import { useReviewContext } from './review-context';
import { stopTranscribing } from './stop-transcribing';
import type { UseReviewResult } from './use-review';
import { useTranscribeMode } from './use-transcribe-mode';

const ALERT = 'rounded-md border border-red-300 bg-red-50 px-3 py-2 text-xs text-red-800';

/** Latest review state and mode, read by the stable guard. */
interface HostSnapshot {
  review: UseReviewResult;
  mode: EditorMode;
}

/** Dialog openers registered by the mounted host. */
const openers = new Set<() => void>();

/**
 * Reopen the transcription source dialog of the mounted host.
 *
 * The round bar offers a Change action without owning the dialog, so it asks
 * the host through this module-level registry.
 *
 * @returns Nothing.
 */
export function openTranscribeDialog(): void {
  for (const open of openers) open();
}

/**
 * Build the guard that commits staged work before the writer leaves transcribing.
 *
 * @param snapshot - Ref holding the latest review state and mode.
 * @param fail - Called with the save failure messages.
 * @returns The guard to register on the mode store.
 */
function guardFor(
  snapshot: RefObject<HostSnapshot>,
  fail: (messages: readonly string[]) => void,
): ModeGuard {
  return async (next: EditorMode): Promise<boolean> => {
    const current = snapshot.current;
    if (current.mode !== 'transcribing' || next === 'transcribing') return true;
    try {
      if (current.review.unsavedCount > 0) {
        const result = await current.review.save();
        if (!result.ok) {
          fail(describeSaveFailure(result));
          return false;
        }
      }
    } catch {
      fail(['Review save failed']);
      return false;
    }
    fail([]);
    current.review.setSessionMeta({ from: undefined });
    return true;
  };
}

/**
 * Install the guard while the host is mounted, or clear it with null.
 *
 * The guard exists only while a transcription source is staged, so every other
 * mode change keeps applying synchronously.
 *
 * @param guard - Guard to register, or null while no source is staged.
 * @returns Nothing.
 */
function useModeGuard(guard: ModeGuard | null): void {
  useEffect(() => {
    registerModeGuard(guard);
    return () => registerModeGuard(null);
  }, [guard]);
}

/**
 * Register a dialog opener while the host is mounted.
 *
 * @param open - Callback that opens the source dialog.
 * @returns Nothing.
 */
function useOpener(open: () => void): void {
  useEffect(() => {
    openers.add(open);
    return () => {
      openers.delete(open);
    };
  }, [open]);
}

/**
 * Render nothing visible except the transcribing dialog and its save failure.
 *
 * @returns The dialog and the alert, or null.
 */
export function TranscribeHost(): ReactNode {
  const review = useReviewContext();
  const { setMode } = useEditorMode();
  const [manualOpen, setManualOpen] = useState(false);
  const [errors, setErrors] = useState<readonly string[]>([]);
  const { from } = review.sessionMeta;
  const { mode, dialogOpen, confirm, cancel } = useTranscribeMode({
    ...(from !== undefined ? { from } : {}),
    onStage: (next) => review.setSessionMeta({ from: next }),
  });
  const snapshot = useRef<HostSnapshot>({ review, mode });
  snapshot.current = { review, mode };
  const guard = useMemo(() => guardFor(snapshot, setErrors), [snapshot, setErrors]);
  const open = useCallback((): void => setManualOpen(true), []);
  useModeGuard(from !== undefined ? guard : null);
  useOpener(open);

  return (
    <>
      {errors.length > 0 && (
        <p role="alert" className={ALERT}>
          {errors.join(' ')}
        </p>
      )}
      {(dialogOpen || manualOpen) && (
        <TranscribeDialog
          {...(from !== undefined ? { from } : {})}
          onConfirm={(name) => {
            setManualOpen(false);
            confirm(name);
          }}
          onCancel={() => {
            setManualOpen(false);
            cancel();
          }}
          onStop={() => {
            setManualOpen(false);
            void stopTranscribing(review, setMode).then(setErrors);
          }}
        />
      )}
    </>
  );
}

export default TranscribeHost;
