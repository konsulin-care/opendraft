/**
 * Lifecycle of the transcribing review mode.
 *
 * The hook couples the shared review mode with the staged transcription
 * source: naming the person opens the source dialog, cancelling goes back to
 * the mode the writer came from, and a source restored with the draft puts the
 * writer straight back into transcribing.
 */

import { useCallback, useEffect, useRef, useState } from 'react';

import { useEditorMode } from './editor-mode';
import type { EditorMode } from './editor-mode';

/** Options of {@link useTranscribeMode}. */
export interface UseTranscribeModeOptions {
  /** Source staged on the review's session meta, when transcribing is named. */
  from?: string;
  /** Stage the transcription source, or clear it with `undefined`. */
  onStage: (from: string | undefined) => void;
}

/** State and actions of the transcribing mode. */
export interface TranscribeModeState {
  /** Current shared review mode. */
  mode: EditorMode;
  /** Whether the source dialog should be open. */
  dialogOpen: boolean;
  /** Stage the trimmed name and close the dialog. */
  confirm: (name: string) => void;
  /** Close the dialog and return to the previous mode. */
  cancel: () => void;
}

/**
 * Keep the transcribing mode and its source dialog in step with the source.
 *
 * @param options - See {@link UseTranscribeModeOptions}.
 * @returns The current mode and the dialog state and actions.
 */
export function useTranscribeMode({ from, onStage }: UseTranscribeModeOptions): TranscribeModeState {
  const { mode, requestMode } = useEditorMode();
  const [dialogOpen, setDialogOpen] = useState(false);
  const previousRef = useRef<EditorMode>('editing');
  const lastModeRef = useRef<EditorMode>(mode);

  useEffect(() => {
    const entered = lastModeRef.current !== 'transcribing' && mode === 'transcribing';
    lastModeRef.current = mode;
    if (mode !== 'transcribing') {
      previousRef.current = mode;
      setDialogOpen(false);
      return;
    }
    if (entered && from === undefined) setDialogOpen(true);
  }, [mode, from]);

  useEffect(() => {
    if (from !== undefined && mode !== 'transcribing') void requestMode('transcribing');
  }, [from, mode, requestMode]);

  const confirm = useCallback(
    (name: string): void => {
      const trimmed = name.trim();
      if (trimmed === '') return;
      onStage(trimmed);
      setDialogOpen(false);
    },
    [onStage],
  );

  const cancel = useCallback((): void => {
    setDialogOpen(false);
    void requestMode(previousRef.current);
  }, [requestMode]);

  return { mode, dialogOpen, confirm, cancel };
}
