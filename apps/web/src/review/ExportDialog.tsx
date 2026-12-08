/**
 * Response-to-reviewers export dialog.
 *
 * Lists the manuscript's review sessions (reviewer, date, summary) with one
 * checkbox each. The default selection is every session created since the
 * user's last export of this repository and manuscript, or all sessions when
 * the user never exported. Export renders the response markdown for the
 * selected sessions, downloads it and remembers the export time, so the next
 * default starts after it.
 */

import { useMemo } from 'react';
import type { ReviewRound, Thread } from '@opendraft/review';

import {
  browserStorage,
  exportStorageKey,
  formatSessionDate,
  sessionLogin,
} from './export-download';
import type { ExportSessionEntry, ExportStorage } from './export-download';
import {
  createExportHandler,
  ResponsePreview,
  useRoundSelection,
} from './ResponsePreview';

export {
  exportStorageKey,
  formatSessionDate,
  readLastExport,
  writeLastExport,
} from './export-download';
export type { ExportSessionEntry, ExportStorage } from './export-download';

/** Props for {@link ExportDialog}. */
export interface ExportDialogProps {
  /** Repository full name, e.g. `owner/repo`; scopes the stored export time. */
  repo: string;
  /** Manuscript id; scopes the stored export time and names the file. */
  manuscript: string;
  /** Sessions of the manuscript, in chronological order. */
  sessions: readonly ExportSessionEntry[];
  /** Folded threads of the manuscript. */
  threads: readonly Thread[];
  /** Manuscript block paths in reading order. */
  blockOrder: readonly string[];
  /** Optional document title of the export. */
  title?: string;
  /** Storage of the last export time; defaults to `localStorage`. */
  storage?: ExportStorage;
  /** Download function; defaults to a browser download. */
  download?: (name: string, text: string) => void;
  /** Current time; defaults to `new Date()`. */
  now?: () => Date;
  /** Called after a successful export. */
  onClose?: () => void;
}

const DIALOG = 'flex flex-col gap-3 rounded-lg border border-gray-300 bg-white p-4';
const TITLE = 'text-base font-semibold text-gray-900';
const LIST = 'flex flex-col gap-2';
const ROW = 'flex items-start gap-2 text-sm text-gray-700';
const META = 'text-xs text-gray-500';
const SUMMARY = 'text-sm text-gray-600 whitespace-pre-line';
const ACTIONS = 'flex items-center justify-end gap-2';
const ROUND_SELECT = 'flex items-center gap-2 text-sm text-gray-700';
const PRIMARY_BUTTON =
  'rounded-md bg-black px-3 py-1.5 text-sm font-medium text-white hover:bg-gray-900 disabled:cursor-not-allowed disabled:opacity-50';
const SECONDARY_BUTTON =
  'rounded-md border border-gray-300 bg-white px-3 py-1.5 text-sm font-medium text-gray-700 hover:bg-gray-100';

interface SessionRowProps {
  entry: ExportSessionEntry;
  checked: boolean;
  onToggle: (path: string) => void;
}
function SessionRow({ entry, checked, onToggle }: SessionRowProps) {
  return (
    <label data-testid="export-session" className={ROW}>
      <input
        type="checkbox"
        data-testid="export-session-checkbox"
        data-session-path={entry.path}
        checked={checked}
        onChange={() => onToggle(entry.path)}
      />
      <span className="flex flex-col">
        <span>
          <span className="font-medium">{sessionLogin(entry.path)}</span>{' '}
          <span className={META}>{formatSessionDate(entry.timestamp)}</span>
        </span>
        {entry.session.summary !== undefined && entry.session.summary !== '' && (
          <span className={SUMMARY}>{entry.session.summary}</span>
        )}
      </span>
    </label>
  );
}

interface SessionListProps {
  sessions: readonly ExportSessionEntry[];
  selected: readonly string[];
  onToggle: (path: string) => void;
}
function SessionList({ sessions, selected, onToggle }: SessionListProps) {
  if (sessions.length === 0) {
    return <p className="text-sm text-gray-500">No review sessions yet.</p>;
  }
  const chosen = new Set(selected);
  return (
    <div className={LIST}>
      {sessions.map((entry) => (
        <SessionRow
          key={entry.path}
          entry={entry}
          checked={chosen.has(entry.path)}
          onToggle={onToggle}
        />
      ))}
    </div>
  );
}

interface RoundSelectProps {
  rounds: readonly ReviewRound[];
  value: string;
  onChange: (path: string) => void;
}
function RoundSelect({ rounds, value, onChange }: RoundSelectProps) {
  return (
    <label className={ROUND_SELECT}>
      Round
      <select
        data-testid="export-round-select"
        value={value}
        onChange={(event) => onChange(event.target.value)}
      >
        {rounds.map((round) => (
          <option key={round.path} value={round.path}>
            Round {round.index} ({formatSessionDate(round.start)})
          </option>
        ))}
      </select>
    </label>
  );
}

interface DialogActionsProps {
  onExport: () => void;
  onClose?: (() => void) | undefined;
  exportDisabled: boolean;
}
function DialogActions({ onExport, onClose, exportDisabled }: DialogActionsProps) {
  return (
    <div className={ACTIONS}>
      {onClose !== undefined && (
        <button type="button" className={SECONDARY_BUTTON} onClick={onClose}>
          Cancel
        </button>
      )}
      <button
        type="button"
        data-testid="export-button"
        className={PRIMARY_BUTTON}
        disabled={exportDisabled}
        onClick={onExport}
      >
        Export
      </button>
    </div>
  );
}

interface DialogBodyProps
  extends Pick<
    ExportDialogProps,
    'sessions' | 'threads' | 'blockOrder' | 'title' | 'repo' | 'manuscript' | 'onClose'
  > {
  rounds: readonly ReviewRound[];
  latestRound: ReviewRound | undefined;
  roundPath: string;
  selected: readonly string[];
  toggle: (path: string) => void;
  chooseRound: (path: string) => void;
  previewRound: ReviewRound | undefined;
  onExport: () => void;
  exportDisabled: boolean;
}
function DialogBody(props: DialogBodyProps) {
  const { rounds, latestRound, roundPath, onExport } = props;
  return (
    <>
      {latestRound !== undefined && (
        <>
          <RoundSelect rounds={rounds} value={roundPath} onChange={props.chooseRound} />
          <ResponsePreview
            sessions={props.sessions}
            selected={props.selected}
            threads={props.threads}
            blockOrder={props.blockOrder}
            title={props.title}
            repo={props.repo}
            manuscript={props.manuscript}
            round={props.previewRound}
          />
        </>
      )}
      <SessionList
        sessions={props.sessions}
        selected={props.selected}
        onToggle={props.toggle}
      />
      <DialogActions
        onExport={onExport}
        onClose={props.onClose}
        exportDisabled={props.exportDisabled}
      />
    </>
  );
}

/**
 * Export dialog of the review reader.
 *
 * @param props - Sessions, threads, manuscript order, storage and download.
 * @returns The dialog listing sessions with their default selection.
 */
export function ExportDialog({
  repo,
  manuscript,
  sessions,
  threads,
  blockOrder,
  title,
  storage,
  download,
  now = () => new Date(),
  onClose,
}: ExportDialogProps) {
  const store = useMemo(() => storage ?? browserStorage(), [storage]);
  const key = useMemo(() => exportStorageKey(repo, manuscript), [repo, manuscript]);
  const { rounds, latestRound, roundPath, selected, toggle, chooseRound } =
    useRoundSelection(sessions, store, key, now);
  const previewRound = rounds.find((round) => round.path === roundPath) ?? latestRound;
  const handleExport = createExportHandler({
    sessions, selected, threads, blockOrder, ...(title === undefined ? {} : { title }),
    manuscript, at: now, storage: store, key,
    ...(download === undefined ? {} : { download }),
    ...(onClose === undefined ? {} : { onClose }),
  });
  return (
    <section data-testid="export-dialog" className={DIALOG}>
      <h2 className={TITLE}>Export response to reviewers</h2>
      <DialogBody
        sessions={sessions}
        threads={threads}
        blockOrder={blockOrder}
        title={title}
        repo={repo}
        manuscript={manuscript}
        onClose={onClose}
        rounds={rounds}
        latestRound={latestRound}
        roundPath={roundPath}
        selected={selected}
        toggle={toggle}
        chooseRound={chooseRound}
        previewRound={previewRound}
        onExport={handleExport}
        exportDisabled={selected.length === 0}
      />
    </section>
  );
}
