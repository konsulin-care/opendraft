import { useEffect } from 'react';

/** Minimal manuscript shape the dialog needs: the id to delete and the title to show. */
export interface DeletableManuscript {
  /** Manuscript folder id removed from `manuscripts/<id>/`. */
  id: string;
  /** Display title shown to the user. */
  title: string;
}

/** Props for {@link DeleteManuscriptDialog}. */
export interface DeleteManuscriptDialogProps {
  /** Manuscript being deleted. */
  manuscript: DeletableManuscript;
  /** Remove the manuscript; called once with the manuscript id on confirm. */
  onConfirm: (id: string) => void | Promise<void>;
  /** Cancel the deletion without removing anything. */
  onCancel: () => void;
}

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
 * Delete and cancel actions; cancel is focused by default so a stray Enter
 * never destroys anything.
 *
 * @param props - Manuscript id and the confirm/cancel handlers.
 */
function DialogActions({
  id,
  onConfirm,
  onCancel,
}: {
  /** Id passed to onConfirm when the delete button is clicked. */
  id: string;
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
        autoFocus
        className="min-h-11 rounded-md px-3 py-1 text-sm text-gray-600 hover:bg-gray-100"
      >
        Cancel
      </button>
      <button
        type="button"
        onClick={() => void onConfirm(id)}
        className="min-h-11 rounded-md bg-red-600 px-3 py-1 text-sm text-white hover:bg-red-700"
      >
        Delete
      </button>
    </div>
  );
}

/**
 * Confirmation panel: heading, manuscript title, warning and actions.
 *
 * @param props - See {@link DeleteManuscriptDialogProps}.
 */
function ConfirmPanel({ manuscript, onConfirm, onCancel }: DeleteManuscriptDialogProps) {
  return (
    <div
      data-testid="delete-manuscript-dialog-panel"
      onClick={(event) => event.stopPropagation()}
      className="relative max-h-[90dvh] w-full overflow-y-auto rounded-t-2xl bg-white p-4 shadow-xl sm:max-w-sm sm:rounded-2xl"
    >
      <h2 className="mb-1 text-sm font-semibold text-gray-900">Delete manuscript?</h2>
      <p className="mb-1 truncate font-mono text-lg text-gray-900">{manuscript.title}</p>
      <p className="mb-3 text-xs text-gray-600">
        Everything under manuscripts/{manuscript.id}/ and its entry in opendraft.yml will
        be removed. This cannot be undone.
      </p>
      <DialogActions id={manuscript.id} onConfirm={onConfirm} onCancel={onCancel} />
    </div>
  );
}

/**
 * Simple confirmation dialog for deleting a manuscript.
 * Shows the manuscript title and warns that everything under
 * `manuscripts/<id>/` plus its `opendraft.yml` entry is removed and cannot be
 * undone. Escape and a backdrop click cancel without deleting.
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
