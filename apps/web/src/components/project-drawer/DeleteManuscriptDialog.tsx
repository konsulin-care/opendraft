import { useEffect, useState } from 'react';

/** Minimal manuscript shape the dialog needs: the id to type and the title to show. */
export interface DeletableManuscript {
  /** Manuscript folder id; typed exactly to unlock the confirm action. */
  id: string;
  /** Display title shown to the user. */
  title: string;
}

/** Props for {@link DeleteManuscriptDialog}. */
export interface DeleteManuscriptDialogProps {
  /** Manuscript being deleted; its exact id unlocks the confirm action. */
  manuscript: DeletableManuscript;
  /** Remove the manuscript; called once with the manuscript id after a match. */
  onConfirm: (id: string) => void | Promise<void>;
  /** Cancel the deletion without removing anything. */
  onCancel: () => void;
}

/** Shared text-input styling for the confirmation field. */
const FIELD_CLASS =
  'mt-1 w-full rounded-md border border-gray-300 px-2 py-1 text-sm focus-visible:outline focus-visible:outline-2 focus-visible:outline-gray-500';

/**
 * Close the dialog when Escape is pressed, from anywhere on the page.
 *
 * @param onCancel - Cancel handler invoked on Escape.
 */
function useEscapeCancel(onCancel: () => void): void {
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onCancel();
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [onCancel]);
}

/**
 * Cancel and delete actions; delete stays disabled until the typed id matches.
 *
 * @param props - Manuscript id, whether the typed id matches, and the handlers.
 */
function DialogActions({
  id,
  matches,
  onConfirm,
  onCancel,
}: {
  /** Id passed to onConfirm when the delete button is clicked. */
  id: string;
  /** Whether the typed id matches; false disables the delete button. */
  matches: boolean;
  /** Remove the manuscript with the given id. */
  onConfirm: (id: string) => void | Promise<void>;
  /** Cancel the deletion without removing anything. */
  onCancel: () => void;
}) {
  return (
    <div className="flex justify-end gap-2">
      <button
        type="button"
        onClick={onCancel}
        className="min-h-11 rounded-md px-3 py-1 text-sm text-gray-600 hover:bg-gray-100"
      >
        Cancel
      </button>
      <button
        type="button"
        onClick={() => void onConfirm(id)}
        disabled={!matches}
        className="min-h-11 rounded-md bg-red-600 px-3 py-1 text-sm text-white hover:bg-red-700 disabled:cursor-not-allowed disabled:opacity-50"
      >
        Delete manuscript
      </button>
    </div>
  );
}

/**
 * Heading, title and warning shown above the confirmation field.
 *
 * @param props - The manuscript to summarise.
 */
function ManuscriptSummary({ manuscript }: { manuscript: DeletableManuscript }) {
  return (
    <>
      <h2 className="mb-1 text-sm font-semibold text-gray-900">Delete manuscript</h2>
      <p className="mb-1 truncate font-mono text-lg text-gray-900">
        {manuscript.title}
      </p>
      <p className="mb-2 text-xs text-gray-600">
        The files under manuscripts/{manuscript.id}/ will be removed. Type the
        manuscript id to confirm deletion.
      </p>
    </>
  );
}

/**
 * Confirmation panel: manuscript summary, type-the-id field and actions.
 *
 * @param props - See {@link DeleteManuscriptDialogProps}.
 */
function ConfirmPanel({ manuscript, onConfirm, onCancel }: DeleteManuscriptDialogProps) {
  const [value, setValue] = useState('');
  const matches = value === manuscript.id;

  /** Submit on Enter, but only when the typed id matches exactly. */
  const onKeyDown = (event: React.KeyboardEvent<HTMLInputElement>) => {
    if (event.key !== 'Enter') return;
    event.preventDefault();
    if (!matches) return;
    void onConfirm(manuscript.id);
  };

  return (
    <div
      data-testid="delete-manuscript-dialog-panel"
      onClick={(event) => event.stopPropagation()}
      className="relative max-h-[90dvh] w-full overflow-y-auto rounded-t-2xl bg-white p-4 shadow-xl sm:max-w-sm sm:rounded-2xl"
    >
      <ManuscriptSummary manuscript={manuscript} />
      <label className="mb-3 block text-sm text-gray-700">
        Manuscript id
        <input
          type="text"
          aria-label="Confirm manuscript id"
          value={value}
          onChange={(event) => setValue(event.target.value)}
          onKeyDown={onKeyDown}
          autoFocus
          autoCapitalize="off"
          autoCorrect="off"
          spellCheck={false}
          autoComplete="off"
          className={FIELD_CLASS}
        />
      </label>
      <DialogActions
        id={manuscript.id}
        matches={matches}
        onConfirm={onConfirm}
        onCancel={onCancel}
      />
    </div>
  );
}

/**
 * Modal dialog for deleting a manuscript with type-the-id confirmation.
 * Shows the manuscript title and warns that the files under
 * `manuscripts/<id>/` are removed. The delete action stays disabled until the
 * input equals the manuscript id exactly, and Enter submits only on a match.
 * Escape and a backdrop click cancel without deleting.
 *
 * @param props - See {@link DeleteManuscriptDialogProps}.
 */
export function DeleteManuscriptDialog({
  manuscript,
  onConfirm,
  onCancel,
}: DeleteManuscriptDialogProps) {
  useEscapeCancel(onCancel);

  return (
    <div
      role="dialog"
      aria-label="Delete manuscript"
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/30 p-4 sm:items-center"
    >
      <div
        data-testid="delete-manuscript-dialog-backdrop"
        aria-hidden="true"
        onClick={onCancel}
        className="fixed inset-0"
      />
      <ConfirmPanel
        manuscript={manuscript}
        onConfirm={onConfirm}
        onCancel={onCancel}
      />
    </div>
  );
}
