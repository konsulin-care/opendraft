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
  /** Called when the writer stops transcribing an already staged source. */
  onStop?: () => void;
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

/** Props for the source name field. */
interface SourceFieldProps {
  /** Current field value. */
  name: string;
  /** Apply a new field value. */
  onChange: (value: string) => void;
}

/**
 * Render the source name field.
 *
 * @param props - Current name and its change handler.
 * @returns The labelled input.
 */
function SourceField({ name, onChange }: SourceFieldProps): ReactNode {
  return (
    <label className={FIELD}>
      Feedback from
      <input
        className={INPUT}
        value={name}
        placeholder="e.g. Prof. Siti Rahayu"
        onChange={(event) => onChange(event.target.value)}
      />
    </label>
  );
}

/** Props for the dialog action row. */
interface DialogActionsProps {
  /** Whether a source is already staged. */
  transcribing: boolean;
  /** Whether the confirm action is enabled. */
  canConfirm: boolean;
  /** Confirm the current source name. */
  onConfirm: () => void;
  /** Dismiss the dialog. */
  onCancel: () => void;
  /** Stop transcribing the staged source. */
  onStop?: () => void;
}

/**
 * Render the stop, cancel and confirm actions.
 *
 * @param props - Transcribing state and the action callbacks.
 * @returns The action row.
 */
function DialogActions({
  transcribing,
  canConfirm,
  onConfirm,
  onCancel,
  onStop,
}: DialogActionsProps): ReactNode {
  return (
    <div className={ACTIONS}>
      {transcribing && (
        <button type="button" className={SECONDARY} onClick={() => onStop?.()}>
          Stop transcribing
        </button>
      )}
      <button type="button" className={SECONDARY} onClick={onCancel}>
        Cancel
      </button>
      <button type="button" className={PRIMARY} disabled={!canConfirm} onClick={onConfirm}>
        {transcribing ? 'Save' : 'Start transcribing'}
      </button>
    </div>
  );
}

/**
 * Render the explanation and the source name field of transcribing mode.
 *
 * @param props - See {@link TranscribeDialogProps}.
 * @returns The modal dialog.
 */
export function TranscribeDialog({
  from,
  onConfirm,
  onCancel,
  onStop,
}: TranscribeDialogProps): ReactNode {
  const [name, setName] = useState(from ?? '');
  const trimmed = name.trim();
  const transcribing = from !== undefined;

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
        <SourceField name={name} onChange={setName} />
        <DialogActions
          transcribing={transcribing}
          canConfirm={trimmed !== ''}
          onConfirm={confirm}
          onCancel={onCancel}
          {...(onStop !== undefined ? { onStop } : {})}
        />
      </div>
    </div>
  );
}

export default TranscribeDialog;
