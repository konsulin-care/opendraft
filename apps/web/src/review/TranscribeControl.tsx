/**
 * Transcribed-feedback control of the review round bar.
 *
 * A mentee can record that a round's feedback was transcribed from someone
 * without a GitHub account. The chosen name is staged as the session-level
 * `from` field, and switching or stopping is refused while the current review
 * still has unsaved changes so a transcription never overwrites pending work.
 */

import { useState } from 'react';
import type { ReactNode } from 'react';

/** Props for {@link TranscribeControl}. */
export interface TranscribeControlProps {
  /** Name currently staged as the transcription source, when active. */
  from?: string;
  /** Number of staged review changes not yet saved. */
  unsavedCount: number;
  /** Stage the transcription source, or clear it with `undefined`. */
  onStage: (from: string | undefined) => void;
}

/** Message shown when a switch or stop would drop unsaved review changes. */
const UNSAVED_MESSAGE = 'Save your current review before switching';

const BAR =
  'flex flex-wrap items-center gap-2 rounded-md border border-gray-200 bg-gray-50 p-3 text-sm';
const FIELD = 'flex flex-col gap-1 text-xs font-medium text-gray-700';
const INPUT = 'rounded-md border border-gray-300 bg-white px-2 py-1 text-sm text-gray-900';
const BUTTON =
  'rounded-md border border-gray-300 bg-white px-3 py-1.5 text-sm font-medium text-gray-700 hover:bg-gray-100';
const ACTIVE = 'text-xs font-medium text-gray-700';
const ERROR = 'text-xs font-medium text-rose-700';

/** Props for the internal name field. */
interface NameFieldProps {
  name: string;
  onChange: (name: string) => void;
}

/**
 * Labelled text input for the transcribed person's name.
 *
 * @param props - Current name and change callback.
 * @returns The labelled input.
 */
function NameField({ name, onChange }: NameFieldProps): ReactNode {
  return (
    <label className={FIELD}>
      Transcribe from
      <input
        className={INPUT}
        value={name}
        onChange={(event) => onChange(event.target.value)}
      />
    </label>
  );
}

/** Props for the internal action buttons. */
interface ActionsProps {
  from?: string;
  name: string;
  onStart: () => void;
  onStop: () => void;
}

/**
 * Start/Stop and conditional Switch buttons for the control.
 *
 * @param props - Active source, typed name and action callbacks.
 * @returns The action buttons plus the active transcription label.
 */
function Actions({ from, name, onStart, onStop }: ActionsProps): ReactNode {
  if (from === undefined) {
    return (
      <button type="button" className={BUTTON} onClick={onStart} disabled={name.trim() === ''}>
        Start
      </button>
    );
  }
  const switching = name.trim() !== '' && name.trim() !== from;
  return (
    <>
      <span className={ACTIVE}>Transcribing feedback from {from}</span>
      {switching && (
        <button type="button" className={BUTTON} onClick={onStart}>
          Switch
        </button>
      )}
      <button type="button" className={BUTTON} onClick={onStop}>
        Stop
      </button>
    </>
  );
}

/**
 * Input plus Start/Stop actions for transcribing feedback from a person.
 *
 * @param props - Active source, unsaved count and staging callback.
 * @returns The transcription control.
 */
export function TranscribeControl({
  from,
  unsavedCount,
  onStage,
}: TranscribeControlProps): ReactNode {
  const [name, setName] = useState(from ?? '');
  const [error, setError] = useState<string | null>(null);

  const guard = (): boolean => {
    if (unsavedCount > 0) {
      setError(UNSAVED_MESSAGE);
      return false;
    }
    setError(null);
    return true;
  };
  const start = (): void => {
    const next = name.trim();
    if (next === '' || !guard()) return;
    onStage(next);
  };
  const stop = (): void => {
    if (!guard()) return;
    setName('');
    onStage(undefined);
  };

  return (
    <div data-testid="transcribe-control" className={BAR}>
      <NameField name={name} onChange={setName} />
      <Actions from={from} name={name} onStart={start} onStop={stop} />
      {error !== null && (
        <p role="alert" className={ERROR}>
          {error}
        </p>
      )}
    </div>
  );
}
