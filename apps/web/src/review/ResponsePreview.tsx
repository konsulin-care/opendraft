/**
 * In-reader preview of the response-to-reviewers letter.
 *
 * The letter is rendered as plain text in a `pre` block so markdown structure,
 * indentation and evidence links stay visible exactly as they will be exported.
 */

import { useMemo, useState } from 'react';
import type { ReactNode } from 'react';
import {
  applySelection,
  defaultExportSelection,
  foldRounds,
  renderResponse,
  roundExportSelection,
} from '@opendraft/review';
import type { ReviewRound, Thread } from '@opendraft/review';

import {
  buildResponseText,
  downloadMarkdown,
  readLastExport,
  responseFileName,
  writeLastExport,
} from './export-download';
import type {
  ExportSessionEntry,
  ExportStorage,
  ResponseTextInput,
} from './export-download';
import { currentOrigin, roundEvidenceHref } from './export-evidence';

/** Input for the response preview letter. */
export interface ResponsePreviewProps {
  /** Sessions of the manuscript. */
  sessions: readonly ExportSessionEntry[];
  /** Paths of the selected sessions. */
  selected: readonly string[];
  /** Folded threads of the manuscript. */
  threads: readonly Thread[];
  /** Manuscript block paths in reading order. */
  blockOrder: readonly string[];
  /** Optional document title of the letter. */
  title?: string;
  /** Site origin used to make evidence links absolute; defaults to the browser. */
  origin?: string;
  /** Repository full name, e.g. `owner/repo`. */
  repo: string;
  /** Manuscript id carried as the reader `manuscript` query. */
  manuscript: string;
  /** Round whose base commit anchors the evidence links, when one is known. */
  round?: ReviewRound;
}

const PREVIEW =
  'max-h-64 overflow-auto rounded-md border border-gray-200 bg-gray-50 p-3';
const PRE = 'whitespace-pre-wrap break-words font-mono text-xs text-gray-800';

/**
 * Build the response letter shown in the preview.
 *
 * @param props - Sessions, selection, threads, route and selected round.
 * @returns The response markdown with compare evidence links.
 */
function previewText(props: ResponsePreviewProps): string {
  if (props.round === undefined) return '';
  const evidenceHref = roundEvidenceHref({
    origin: props.origin ?? currentOrigin(),
    repo: props.repo,
    manuscript: props.manuscript,
    round: props.round,
  });
  const chosen = new Set(
    applySelection(props.sessions, props.selected).map((entry) => entry.path),
  );
  const sessions = props.sessions.filter((entry) => chosen.has(entry.path));
  return renderResponse({
    threads: props.threads,
    sessions: sessions.map(({ path, session }) => ({ path, session })),
    blockOrder: props.blockOrder,
    ...(props.title === undefined ? {} : { title: props.title }),
    ...(evidenceHref === undefined ? {} : { evidenceHref }),
  });
}

/** Input of one response export run. */
export interface ExportHandlerInput extends ResponseTextInput {
  /** Manuscript id used in the download file name. */
  manuscript: string;
  /** Current time of the export. */
  at: () => Date;
  /** Storage of the last export time. */
  storage: ExportStorage;
  /** Storage key of the repository and manuscript. */
  key: string;
  /** Download function; defaults to a browser download. */
  download?: (name: string, text: string) => void;
  /** Called after a successful export. */
  onClose?: () => void;
}

/**
 * Create the export handler of the dialog.
 *
 * @param input - Letter input, route parts, storage, download and close callback.
 * @returns A handler that downloads the letter and records the export time.
 */
export function createExportHandler(input: ExportHandlerInput): () => void {
  return () => {
    const at = input.at();
    const text = buildResponseText(input);
    (input.download ?? downloadMarkdown)(responseFileName(input.manuscript, at), text);
    writeLastExport(input.storage, input.key, at);
    input.onClose?.();
  };
}

interface ExportSelectionState {
  selected: readonly string[];
  toggle: (path: string) => void;
  replace: (paths: readonly string[]) => void;
}
function useExportSelection(initial: readonly string[]): ExportSelectionState {
  const [selected, setSelected] = useState<readonly string[]>(initial);
  const toggle = (path: string): void => {
    setSelected((current) =>
      current.includes(path)
        ? current.filter((entry) => entry !== path)
        : [...current, path],
    );
  };
  const replace = (paths: readonly string[]): void => setSelected(paths);
  return { selected, toggle, replace };
}

/** Round and checkbox selection state of the export dialog. */
export interface RoundSelectionState {
  rounds: readonly ReviewRound[];
  latestRound: ReviewRound | undefined;
  roundPath: string;
  selected: readonly string[];
  toggle: (path: string) => void;
  chooseRound: (path: string) => void;
}

/**
 * Fold the rounds of the manuscript and track the dialog selection.
 *
 * @param sessions - Sessions offered in the dialog.
 * @param store - Storage of the last export time.
 * @param key - Storage key of the repository and manuscript.
 * @param now - Current time.
 * @returns The folded rounds and the current selection state.
 */
export function useRoundSelection(
  sessions: readonly ExportSessionEntry[],
  store: ExportStorage,
  key: string,
  now: () => Date,
): RoundSelectionState {
  const rounds = useMemo(
    () =>
      foldRounds(
        sessions.map((entry) => ({ path: entry.path, session: entry.session })),
        now(),
      ),
    [sessions, now],
  );
  const latestRound = rounds[rounds.length - 1];
  const fallbackSelection = useMemo(
    () => defaultExportSelection(sessions, readLastExport(store, key)),
    [sessions, store, key],
  );
  const { selected, toggle, replace } = useExportSelection(
    latestRound === undefined
      ? fallbackSelection
      : roundExportSelection(sessions, latestRound),
  );
  const [roundPath, setRoundPath] = useState(latestRound?.path ?? '');
  const chooseRound = (path: string): void => {
    setRoundPath(path);
    const round = rounds.find((candidate) => candidate.path === path);
    replace(round === undefined ? fallbackSelection : roundExportSelection(sessions, round));
  };
  return { rounds, latestRound, roundPath, selected, toggle, chooseRound };
}

/**
 * Render the letter text of the selected round.
 *
 * @param props - Sessions, selection, threads, route and selected round.
 * @returns The preview block containing the letter.
 */
export function ResponsePreview(props: ResponsePreviewProps): ReactNode {
  return (
    <div data-testid="response-preview" className={PREVIEW}>
      <pre className={PRE}>{previewText(props)}</pre>
    </div>
  );
}
