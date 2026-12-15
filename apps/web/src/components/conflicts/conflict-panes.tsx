/**
 * Side panes and original-text toggle used by {@link ConflictCard}.
 *
 * Local panes are tinted blue, remote panes purple, and the base pane stays
 * neutral so the two competing versions stand out.
 */

import type { RemoteAuthor } from '../../conflicts/session-store';

/** Visual side of a conflict pane. */
export type PaneSide = 'local' | 'remote' | 'original';

/** Props for {@link ConflictPane}. */
export interface ConflictPaneProps {
  /** Heading shown above the pane text. */
  label: string;
  /** Pane text, or null when that side deleted the hunk. */
  text: string | null;
  /** Which side this pane represents. */
  side: PaneSide;
}

const SIDE_CLASSES: Record<PaneSide, string> = {
  local: 'border-blue-500 bg-blue-50',
  remote: 'border-purple-500 bg-purple-50',
  original: 'border-gray-200 bg-gray-50',
};

/**
 * Prefix a remote author name with `@` unless it already carries one.
 *
 * @param name - Author name recorded on the remote commit.
 * @returns The display handle.
 */
function authorHandle(name: string): string {
  return name.startsWith('@') ? name : `@${name}`;
}

/**
 * Label of the remote pane, including the author handle when known.
 *
 * @param author - Remote author metadata, or null when unknown.
 * @returns "Theirs · @author" or plain "Theirs".
 */
export function theirsLabel(author: RemoteAuthor | null | undefined): string {
  if (!author?.name) return 'Theirs';
  return `Theirs · ${authorHandle(author.name)}`;
}

/**
 * Render one side of the conflict, showing "Deleted" for a null side.
 *
 * @param props - Side text, pane label and visual side.
 */
export function ConflictPane({ label, text, side }: ConflictPaneProps) {
  const dataSide = side === 'original' ? undefined : side;
  return (
    <section
      aria-label={label}
      data-side={dataSide}
      className={`min-w-0 flex-1 rounded-md border p-2 ${SIDE_CLASSES[side]}`}
    >
      <h4 className="mb-1 text-xs font-medium text-gray-700">{label}</h4>
      {text === null ? (
        <p className="text-sm italic text-gray-500">Deleted</p>
      ) : (
        <pre className="whitespace-pre-wrap break-words text-sm text-gray-900">{text}</pre>
      )}
    </section>
  );
}

/**
 * Toggle that reveals the common ancestor text of a hunk.
 *
 * @param props - Base text, current state and the toggle handler.
 */
export function OriginalToggle({
  base,
  show,
  onToggle,
}: {
  base: string | null;
  show: boolean;
  onToggle: () => void;
}) {
  return (
    <div className="mt-2">
      <button
        type="button"
        aria-pressed={show}
        aria-expanded={show}
        onClick={onToggle}
        className="min-h-11 rounded-md px-2 py-1 text-xs text-gray-600 hover:bg-gray-100"
      >
        {show ? 'Hide original' : 'Show original'}
      </button>
      {show ? (
        <div className="mt-1">
          <ConflictPane label="Original" text={base} side="original" />
        </div>
      ) : null}
    </div>
  );
}
