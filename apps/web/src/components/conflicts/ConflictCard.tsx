/**
 * Inline conflict card for one three-way merge hunk.
 *
 * Shows the local and remote sides, exposes a "Show original" toggle for the
 * common ancestor, and reports one of the three resolutions. Once a decision
 * exists the card collapses to its result with a Change button to reopen it.
 */

import { useState } from 'react';
import type { ConflictHunk, Resolution } from '@opendraft/manuscript';
import type { RemoteAuthor } from '../../conflicts/session-store';
import { SourceEditor } from '../SourceEditor';

/** Props for {@link ConflictCard}. */
export interface ConflictCardProps {
  /** The conflicting hunk to resolve. */
  hunk: ConflictHunk;
  /** Remote author whose change touched this path, when known. */
  author?: RemoteAuthor | null;
  /** Current decision, or null while the hunk is undecided. */
  decision?: Resolution | null;
  /** Report a new resolution for the hunk. */
  onResolve: (resolution: Resolution) => void;
  /** Called when the user wants to change an existing decision. */
  onChange?: () => void;
}

const MINUTE_MS = 60 * 1000;
const HOUR_MS = 60 * MINUTE_MS;
const DAY_MS = 24 * HOUR_MS;
const MONTH_MS = 30 * DAY_MS;
const YEAR_MS = 365 * DAY_MS;

/**
 * Format a timestamp as a short relative time such as "2 hours ago".
 *
 * @param timestamp - ISO timestamp of the remote commit.
 * @param now - Clock used for the comparison, defaulting to the current time.
 * @returns The relative phrase, or an empty string for an invalid timestamp.
 */
export function formatRelativeTime(timestamp: string, now: number = Date.now()): string {
  const time = Date.parse(timestamp);
  if (Number.isNaN(time)) return '';
  const elapsed = Math.max(0, now - time);
  if (elapsed < MINUTE_MS) return 'just now';
  if (elapsed < HOUR_MS) {
    const minutes = Math.floor(elapsed / MINUTE_MS);
    return `${minutes} minute${minutes === 1 ? '' : 's'} ago`;
  }
  if (elapsed < DAY_MS) {
    const hours = Math.floor(elapsed / HOUR_MS);
    return `${hours} hour${hours === 1 ? '' : 's'} ago`;
  }
  if (elapsed < MONTH_MS) {
    const days = Math.floor(elapsed / DAY_MS);
    return `${days} day${days === 1 ? '' : 's'} ago`;
  }
  if (elapsed < YEAR_MS) {
    const months = Math.floor(elapsed / MONTH_MS);
    return `${months} month${months === 1 ? '' : 's'} ago`;
  }
  const years = Math.floor(elapsed / YEAR_MS);
  return `${years} year${years === 1 ? '' : 's'} ago`;
}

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
 * Label of the remote pane, including the relative commit time when present.
 *
 * @param author - Remote author metadata, or null when unknown.
 * @param now - Clock used for the relative time.
 * @returns The pane label.
 */
function remoteLabel(author: RemoteAuthor | null | undefined, now: number): string {
  if (!author) return 'Their version';
  const relative = formatRelativeTime(author.timestamp, now);
  const handle = authorHandle(author.name);
  return relative ? `${handle} · ${relative}` : handle;
}

/**
 * Render one side of the conflict, showing "Deleted" for a null side.
 *
 * @param props - Side text and pane label.
 */
function ConflictPane({ label, text }: { label: string; text: string | null }) {
  return (
    <section aria-label={label} className="min-w-0 flex-1 rounded-md border border-gray-200 bg-gray-50 p-2">
      <h4 className="mb-1 text-xs font-medium text-gray-600">{label}</h4>
      {text === null ? (
        <p className="text-sm italic text-gray-500">Deleted</p>
      ) : (
        <pre className="whitespace-pre-wrap break-words text-sm text-gray-900">{text}</pre>
      )}
    </section>
  );
}

/**
 * Text a resolution contributes to the merged file.
 *
 * @param hunk - The hunk being resolved.
 * @param resolution - The user's choice.
 * @returns The resulting text, or null when the choice deletes the hunk.
 */
function resolutionText(hunk: ConflictHunk, resolution: Resolution): string | null {
  if (resolution.kind === 'local') return hunk.local;
  if (resolution.kind === 'remote') return hunk.remote;
  return resolution.text;
}

/**
 * Combine-panel editor and actions. Its own component keeps the draft text
 * alive only while the panel is open.
 *
 * @param props - Hunk text, save and cancel handlers.
 */
function CombinePanel({
  hunk,
  onSave,
  onCancel,
}: {
  hunk: ConflictHunk;
  onSave: (text: string) => void;
  onCancel: () => void;
}) {
  const [text, setText] = useState<string>(
    () => `${hunk.remote ?? ''}\n\n${hunk.local ?? ''}`,
  );

  return (
    <div className="mt-2 flex flex-col gap-2">
      <SourceEditor value={text} onChange={setText} language="markdown" className="min-h-32" />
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
          onClick={() => onSave(text)}
          className="min-h-11 rounded-md bg-gray-900 px-4 py-1 text-sm text-white hover:bg-gray-800"
        >
          Save
        </button>
      </div>
    </div>
  );
}

/**
 * Collapsed card for a decided hunk, showing the resolved text and a Change
 * button that reopens the hunk.
 *
 * @param props - Hunk, its decision and the reopen handler.
 */
function ResolvedCard({
  hunk,
  decision,
  onChange,
}: {
  hunk: ConflictHunk;
  decision: Resolution;
  onChange?: () => void;
}) {
  const result = resolutionText(hunk, decision);
  return (
    <div aria-label="Resolved conflict" className="my-2 rounded-md border border-gray-200 bg-white p-2">
      {result === null ? (
        <p className="text-sm italic text-gray-500">Deleted</p>
      ) : (
        <pre className="whitespace-pre-wrap break-words text-sm text-gray-900">{result}</pre>
      )}
      <div className="mt-2 flex justify-end">
        <button
          type="button"
          onClick={() => onChange?.()}
          className="min-h-11 rounded-md px-3 py-1 text-sm text-gray-600 hover:bg-gray-100"
        >
          Change
        </button>
      </div>
    </div>
  );
}

/**
 * Toggle that reveals the common ancestor text of a hunk.
 *
 * @param props - Base text, current state and the toggle handler.
 */
function OriginalToggle({ base, show, onToggle }: { base: string | null; show: boolean; onToggle: () => void }) {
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
          <ConflictPane label="Original" text={base} />
        </div>
      ) : null}
    </div>
  );
}

/**
 * Row of resolution buttons for an undecided hunk.
 *
 * @param props - Handlers for the three resolution choices.
 */
function ResolutionActions({
  onLocal,
  onRemote,
  onCombine,
}: {
  onLocal: () => void;
  onRemote: () => void;
  onCombine: () => void;
}) {
  const className =
    'min-h-11 rounded-md border border-gray-300 bg-white px-3 py-1 text-sm text-gray-700 hover:bg-gray-100';
  return (
    <div className="mt-2 flex flex-wrap justify-end gap-2">
      <button type="button" onClick={onLocal} className={className}>
        Use yours
      </button>
      <button type="button" onClick={onRemote} className={className}>
        Use theirs
      </button>
      <button type="button" onClick={onCombine} className={className}>
        Combine
      </button>
    </div>
  );
}

/**
 * Card for one conflict hunk. Undecided hunks show both sides and the three
 * resolution buttons; a decided card collapses to its result.
 *
 * @param props - See {@link ConflictCardProps}.
 */
export function ConflictCard({ hunk, author, decision = null, onResolve, onChange }: ConflictCardProps) {
  const [showOriginal, setShowOriginal] = useState(false);
  const [combining, setCombining] = useState(false);

  if (decision) {
    return <ResolvedCard hunk={hunk} decision={decision} onChange={onChange} />;
  }

  return (
    <div role="group" aria-label={`Conflict in ${hunk.path}`} className="my-2 rounded-md border border-amber-500 bg-amber-100 p-2">
      <div className="flex flex-col gap-2 sm:flex-row">
        <ConflictPane label="Your version" text={hunk.local} />
        <ConflictPane label={remoteLabel(author, Date.now())} text={hunk.remote} />
      </div>
      <OriginalToggle
        base={hunk.base}
        show={showOriginal}
        onToggle={() => setShowOriginal((current) => !current)}
      />
      <ResolutionActions
        onLocal={() => onResolve({ kind: 'local' })}
        onRemote={() => onResolve({ kind: 'remote' })}
        onCombine={() => setCombining(true)}
      />
      {combining ? (
        <CombinePanel
          hunk={hunk}
          onCancel={() => setCombining(false)}
          onSave={(text) => {
            setCombining(false);
            onResolve({ kind: 'combined', text });
          }}
        />
      ) : null}
    </div>
  );
}
