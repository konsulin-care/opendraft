/**
 * Preview step shown before Submit and Send update.
 *
 * The bar names the review step and lets the author confirm the change preview
 * (which opens the original send/update dialog) or go back without submitting.
 * The matching {@link useSubmitPreview} hook owns the preview state and the
 * forkBase diff base so the header section stays small.
 */

import { useCallback, useState } from 'react';
import type { ReactNode } from 'react';
import { useEditorMode } from '../../review/editor-mode';

/** Action previewed before it runs. */
export type SubmitPreviewMode = 'send' | 'update';

/** Props for {@link SubmitPreviewBar}. */
export interface SubmitPreviewBarProps {
  /** Runs the original submit or update action. */
  onConfirm: () => void;
  /** Cancels the preview without running the action. */
  onBack: () => void;
  /** Optional extra content shown beside the label, such as the action name. */
  children?: ReactNode;
}

/** Options of {@link useSubmitPreview}. */
export interface SubmitPreviewOptions {
  /** Whether the draft recorded a fork base to diff against. */
  hasForkBase: boolean;
  /** Whether the change diff is already loaded. */
  showingChanges: boolean;
  /** Load the forkBase diff into the editor. */
  showChanges: () => Promise<void>;
  /** Run the previewed action after Confirm. */
  onConfirm: (mode: SubmitPreviewMode) => void;
}

/** State and actions returned by {@link useSubmitPreview}. */
export interface SubmitPreview {
  /** Previewed action, or null while no preview shows. */
  mode: SubmitPreviewMode | null;
  /** Show the change preview before the given action runs. */
  start: (mode: SubmitPreviewMode) => void;
  /** Run the previewed action and clear the diff base. */
  confirm: () => void;
  /** Close the preview without running the action. */
  cancel: () => void;
}

const BAR =
  'flex flex-wrap items-center justify-between gap-3 rounded-lg border border-gray-200 bg-white px-3 py-2 shadow-sm';
const LABEL = 'text-sm font-medium text-gray-900';
const ACTIONS = 'flex items-center gap-2';
const BACK_BUTTON =
  'min-h-9 rounded-md px-3 text-sm text-gray-600 hover:bg-gray-100 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-gray-400';
const CONFIRM_BUTTON =
  'min-h-9 rounded-md bg-black px-3 text-sm font-medium text-white hover:bg-gray-900 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-gray-700';

/**
 * Hold the change-preview step shared by Submit and Send update.
 *
 * Starting the preview sets the forkBase diff base when the draft has one and
 * the diff is not loaded yet. Confirm clears the diff base and runs the
 * original action; cancel only clears it.
 *
 * @param options - Fork base availability, diff state and confirm handler.
 * @returns The preview mode and its start, confirm and cancel actions.
 */
export function useSubmitPreview(options: SubmitPreviewOptions): SubmitPreview {
  const { hasForkBase, showingChanges, showChanges, onConfirm } = options;
  const { clearDiffBase } = useEditorMode();
  const [mode, setMode] = useState<SubmitPreviewMode | null>(null);
  const start = useCallback(
    (next: SubmitPreviewMode): void => {
      if (showingChanges || !hasForkBase) {
        setMode(next);
        return;
      }
      void showChanges().then(
        () => setMode(next),
        () => setMode(next),
      );
    },
    [hasForkBase, showingChanges, showChanges],
  );
  const confirm = useCallback((): void => {
    const target = mode;
    clearDiffBase();
    setMode(null);
    if (target !== null) onConfirm(target);
  }, [clearDiffBase, mode, onConfirm]);
  const cancel = useCallback((): void => {
    clearDiffBase();
    setMode(null);
  }, [clearDiffBase]);
  return { mode, start, confirm, cancel };
}

/**
 * Render the preview bar with a Confirm and a Back action.
 *
 * @param props - Confirm and back handlers, plus optional extra content.
 * @returns The preview bar.
 */
export function SubmitPreviewBar({ onConfirm, onBack, children }: SubmitPreviewBarProps) {
  return (
    <div data-testid="submit-preview-bar" aria-label="Review your changes" className={BAR}>
      <div className={LABEL}>
        Review your changes
        {children}
      </div>
      <div className={ACTIONS}>
        <button type="button" onClick={onBack} className={BACK_BUTTON}>
          Back
        </button>
        <button type="button" onClick={onConfirm} className={CONFIRM_BUTTON}>
          Confirm
        </button>
      </div>
    </div>
  );
}

export default SubmitPreviewBar;
