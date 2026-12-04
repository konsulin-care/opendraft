import { useState } from 'react';
import { toManuscriptId } from '../../project/slugify';

/** Props for {@link NewManuscriptDialog}. */
export interface NewManuscriptDialogProps {
  /** Create the manuscript from the trimmed title; rejecting keeps the dialog open. */
  onCreate: (title: string) => Promise<void>;
  /** Close the dialog without creating a manuscript. */
  onClose: () => void;
}

/** Shared text-input styling for the dialog field. */
const FIELD_CLASS =
  'mt-1 w-full rounded-md border border-gray-300 px-2 py-1 text-sm focus-visible:outline focus-visible:outline-2 focus-visible:outline-gray-500';

/**
 * Title field with a muted preview of the derived manuscript folder.
 *
 * @param props - Current title and its change handler.
 */
function TitleField({
  value,
  onChange,
}: {
  /** Current title text. */
  value: string;
  /** Receive the new title text. */
  onChange: (value: string) => void;
}) {
  return (
    <label className="mb-3 block text-sm text-gray-700">
      Manuscript title
      <input
        type="text"
        aria-label="Manuscript title"
        value={value}
        onChange={(event) => onChange(event.target.value)}
        className={FIELD_CLASS}
      />
      <span className="mt-1 block font-mono text-xs text-muted">
        manuscripts/{toManuscriptId(value)}
      </span>
    </label>
  );
}

/**
 * Cancel and create actions; create stays disabled while the trimmed title
 * is empty or a create is in flight.
 *
 * @param props - Whether creating is allowed and the cancel handler.
 */
function DialogFooter({
  canCreate,
  onClose,
}: {
  /** Whether the form is valid enough to create the manuscript. */
  canCreate: boolean;
  /** Close the dialog without creating a manuscript. */
  onClose: () => void;
}) {
  return (
    <div className="flex justify-end gap-2">
      <button
        type="button"
        onClick={onClose}
        className="rounded-md px-3 py-1 text-sm text-gray-600 hover:bg-gray-100"
      >
        Cancel
      </button>
      <button
        type="submit"
        disabled={!canCreate}
        className="rounded-md bg-black px-3 py-1 text-sm text-white hover:bg-gray-900 disabled:cursor-not-allowed disabled:opacity-50"
      >
        Create
      </button>
    </div>
  );
}

/**
 * Modal dialog for creating a manuscript. The title is the only field; the
 * folder id is derived with {@link toManuscriptId}. A failed create shows the
 * rejection message in an alert and keeps the dialog open.
 *
 * @param props - See {@link NewManuscriptDialogProps}.
 */
export function NewManuscriptDialog({ onCreate, onClose }: NewManuscriptDialogProps) {
  const [title, setTitle] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const trimmedTitle = title.trim();
  const canCreate = trimmedTitle !== '' && !busy;

  /** Submit the dialog when the form is valid; close only on success. */
  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!canCreate) return;
    setBusy(true);
    setError(null);
    try {
      await onCreate(trimmedTitle);
      onClose();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause));
      setBusy(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-label="New manuscript"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/30 p-4"
    >
      <form
        onSubmit={submit}
        aria-label="New manuscript form"
        className="w-full max-w-sm rounded-lg bg-white p-4 shadow-xl"
      >
        <h2 className="mb-3 text-sm font-semibold text-gray-900">New manuscript</h2>
        <TitleField value={title} onChange={setTitle} />
        {error !== null && (
          <p role="alert" className="mb-3 text-xs text-red-600">
            {error}
          </p>
        )}
        <DialogFooter canCreate={canCreate} onClose={onClose} />
      </form>
    </div>
  );
}
