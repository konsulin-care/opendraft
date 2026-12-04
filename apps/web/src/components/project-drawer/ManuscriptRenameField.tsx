import { useEffect, useRef, useState } from 'react';
import type { KeyboardEvent, RefObject } from 'react';

/** Props for {@link ManuscriptRenameField}. */
export interface ManuscriptRenameFieldProps {
  /** The current manuscript name; the field starts with this text selected. */
  value: string;
  /** Accessible label for the input. */
  label?: string;
  /** Rename the manuscript; resolves when the rename completed and rejects on failure. */
  onRename: (name: string) => Promise<void>;
  /** Exit the rename field, whether the rename happened or not. */
  onDone: () => void;
}

const INPUT_CLASS =
  'w-full rounded-md border border-outline bg-white px-2 py-1 text-sm focus-visible:outline-2 focus-visible:outline-gray-500';

const SAVE_ERROR = 'Could not rename.';

interface Ref<T> {
  current: T;
}

interface CommitContext {
  draft: string;
  value: string;
  onRename: (name: string) => Promise<void>;
  onDone: () => void;
  inFlightRef: Ref<boolean>;
  settledRef: Ref<boolean>;
  setError: (error: string | null) => void;
}

/**
 * Focus the input and select its whole text on mount.
 *
 * @param inputRef - Ref to the input element.
 */
function useFocusSelect(inputRef: RefObject<HTMLInputElement | null>): void {
  useEffect(() => {
    const input = inputRef.current;
    if (!input) return;
    input.focus();
    input.select();
  }, [inputRef]);
}

/**
 * Call the exit handler at most once.
 *
 * @param settledRef - Guards against repeated exits.
 * @param handler - The caller's onDone.
 */
function finishOnce(settledRef: Ref<boolean>, handler: () => void): void {
  if (settledRef.current) return;
  settledRef.current = true;
  handler();
}

/**
 * Commit the current draft through the rename action.
 *
 * An empty or unchanged name exits without renaming. A rename in flight
 * absorbs any repeat commit so Enter followed by blur renames once.
 *
 * @param context - The draft, callbacks, and refs needed to commit.
 */
async function commitDraft(context: CommitContext): Promise<void> {
  const { draft, value, onRename, onDone, inFlightRef, settledRef, setError } = context;
  if (inFlightRef.current || settledRef.current) return;
  const trimmed = draft.trim();
  if (trimmed === '' || trimmed === value) {
    finishOnce(settledRef, onDone);
    return;
  }
  inFlightRef.current = true;
  setError(null);
  try {
    await onRename(trimmed);
    finishOnce(settledRef, onDone);
  } catch {
    setError(SAVE_ERROR);
  } finally {
    inFlightRef.current = false;
  }
}

/**
 * Handle Enter (commit) and Escape (cancel) inside the field.
 *
 * @param event - The input keydown event.
 * @param commit - Commit the current draft.
 * @param finish - Exit without renaming.
 */
function handleKeyDown(
  event: KeyboardEvent<HTMLInputElement>,
  commit: () => void,
  finish: () => void,
): void {
  if (event.key === 'Enter') {
    event.preventDefault();
    commit();
    return;
  }
  if (event.key === 'Escape') {
    event.preventDefault();
    event.stopPropagation();
    finish();
  }
}

/**
 * Own the rename draft, focus, and commit wiring for the field.
 *
 * @param props - The value and callbacks from {@link ManuscriptRenameFieldProps}.
 * @returns The draft state and input handlers.
 */
function useManuscriptRename({
  value,
  onRename,
  onDone,
}: Pick<ManuscriptRenameFieldProps, 'value' | 'onRename' | 'onDone'>) {
  const [draft, setDraft] = useState(value);
  const [error, setError] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const inFlightRef = useRef(false);
  const settledRef = useRef(false);

  useFocusSelect(inputRef);

  const finish = (): void => finishOnce(settledRef, onDone);
  const commit = (): void => {
    void commitDraft({
      draft,
      value,
      onRename,
      onDone,
      inFlightRef,
      settledRef,
      setError,
    });
  };
  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>): void =>
    handleKeyDown(event, commit, finish);

  return { draft, setDraft, error, inputRef, onKeyDown, onBlur: commit };
}

/**
 * Inline rename field for a manuscript row.
 *
 * The input autofocuses with the whole name selected. Enter and blur commit,
 * Escape cancels, and a rejected rename keeps the field open with an inline
 * alert.
 *
 * @param props - See {@link ManuscriptRenameFieldProps}.
 */
export function ManuscriptRenameField({
  value,
  label = 'Manuscript name',
  onRename,
  onDone,
}: ManuscriptRenameFieldProps) {
  const { draft, setDraft, error, inputRef, onKeyDown, onBlur } = useManuscriptRename({
    value,
    onRename,
    onDone,
  });

  return (
    <div className="w-full">
      <input
        ref={inputRef}
        type="text"
        aria-label={label}
        className={INPUT_CLASS}
        value={draft}
        onChange={(event) => setDraft(event.target.value)}
        onKeyDown={onKeyDown}
        onBlur={onBlur}
      />
      {error ? (
        <span role="alert" className="mt-1 block text-xs text-red-600">
          {error}
        </span>
      ) : null}
    </div>
  );
}
