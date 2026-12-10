/**
 * Source dialog of the transcribing review mode.
 *
 * Transcribing records feedback the mentee collected outside OpenDraft on
 * behalf of someone without a GitHub account, so the writer has to name that
 * person before any thread is staged under their name.
 */

import { useState } from 'react';
import type { ReactNode } from 'react';

/** Props for {@link TranscribeDialog}. */
export interface TranscribeDialogProps {
  /** Name already staged as the transcription source, used as the initial value. */
  from?: string;
  /** Called with the trimmed name when the writer confirms. */
  onConfirm: (name: string) => void;
  /** Called when the writer dismisses the dialog. */
  onCancel: () => void;
}

const PANEL = 'w-full max-w-md rounded-lg border border-gray-200 bg-white p-4 shadow-lg';
const TITLE = 'text-sm font-semibold text-gray-900';
const BODY = 'mt-2 text-xs leading-relaxed text-gray-600';
const FIELD = 'mt-3 flex flex-col gap-1 text-xs font-medium text-gray-700';
const INPUT = 'rounded-md border border-gray-300 bg-white px-2 py-1 text-sm text-gray-900';
const ACTIONS = 'mt-4 flex items-center justify-end gap-2';
const SECONDARY =
  'rounded-md border border-gray-300 bg-white px-3 py-1.5 text-sm font-medium text-gray-700 hover:bg-gray-100';
const PRIMARY =
  'rounded-md bg-black px-3 py-1.5 text-sm font-medium text-white hover:bg-gray-900 disabled:cursor-not-allowed disabled:opacity-50';

/**
 * Render the explanation and the source name field of transcribing mode.
 *
 * @param props - See {@link TranscribeDialogProps}.
 * @returns The modal dialog.
 */
export function TranscribeDialog({ from, onConfirm, onCancel }: TranscribeDialogProps): ReactNode {
  const [name, setName] = useState(from ?? '');
  const trimmed = name.trim();

  const confirm = (): void => {
    if (trimmed === '') return;
    onConfirm(trimmed);
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/30 p-4">
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="transcribe-dialog-title"
        className={PANEL}
      >
        <h2 id="transcribe-dialog-title" className={TITLE}>
          Transcribing feedback
        </h2>
        <p className={BODY}>
          Record feedback you collected outside OpenDraft — email, a call, a marked-up draft — on
          behalf of someone without a GitHub account. Everything you stage while transcribing is
          attributed to them when you save: comments, replies, edits, suggestions and your verdict.
        </p>
        <label className={FIELD}>
          Feedback from
          <input
            className={INPUT}
            value={name}
            placeholder="e.g. Prof. Siti Rahayu"
            onChange={(event) => setName(event.target.value)}
          />
        </label>
        <div className={ACTIONS}>
          <button type="button" className={SECONDARY} onClick={onCancel}>
            Cancel
          </button>
          <button type="button" className={PRIMARY} disabled={trimmed === ''} onClick={confirm}>
            Start transcribing
          </button>
        </div>
      </div>
    </div>
  );
}

export default TranscribeDialog;
