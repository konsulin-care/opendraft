/**
 * Merge control bar shown above the editor while a conflict session waits for
 * decisions. Wide viewports show the full toolbar; narrow viewports show a
 * slim strip and a fixed bottom action bar.
 */
import { useState } from 'react';
import type { Decisions, Resolution } from '@opendraft/manuscript';
import {
  nextConflict,
  openTargetFor,
  prevConflict,
  scrollToHunk,
} from '../../conflicts/conflict-navigation';
import { useConflictContext } from '../../conflicts/conflict-context';
import { bulkScope, mergeProgress, undecidedInScope } from '../../conflicts/merge-progress';
import type { ConflictSession } from '../../conflicts/session-store';
import { NARROW_QUERY, useMediaQuery } from '../../hooks/use-media-query';
import { useVirtualKeyboard } from '../../hooks/useVirtualKeyboard';

/** Props for {@link MergeBar}. */
export interface MergeBarProps {
  /** Repository-relative path of the file currently open in the editor. */
  activePath: string;
  /** Open another file in the editor. */
  openFile: (path: string) => void;
}

/** Resolver passed through the conflict context. */
type HunkResolver = (hunkId: string, resolution: Resolution) => Promise<void> | void;

/** Options for the bulk keep-all action. */
interface KeepAllOptions {
  kind: 'local' | 'remote';
  activePath: string;
  session: ConflictSession;
  decisions: Decisions;
  resolveHunk: HunkResolver;
}

/** Options used to build the merge bar controller. */
interface ControllerOptions extends Omit<KeepAllOptions, 'kind'> {
  openFile: (path: string) => void;
  finishMerge?: () => Promise<void> | void;
  abortMerge?: () => Promise<void> | void;
  currentHunkId: string | null;
  setCurrentHunkId: (id: string) => void;
}

/** Shared state and handlers used by both layouts. */
interface MergeController {
  progress: { resolved: number; total: number };
  remaining: number;
  jump: (direction: 'next' | 'prev') => void;
  keep: (kind: 'local' | 'remote') => void;
  cancelMerge: () => void;
  finish: () => void;
}

/** Props of the layout views. */
interface MergeBarViewProps {
  controller: MergeController;
}

/** Props of the compact layout. */
interface CompactViewProps extends MergeBarViewProps {
  keyboardOpen: boolean;
}

const BUTTON_CLASS =
  'min-h-9 rounded-md border border-gray-300 bg-white px-3 py-1 text-sm text-gray-700 hover:bg-gray-100 disabled:cursor-not-allowed disabled:opacity-50';

/** Scroll to a hunk after the browser paints the newly opened file. */
function scrollAfterFrame(hunkId: string): void {
  const run = (): void => scrollToHunk(hunkId);
  if (typeof requestAnimationFrame === 'function') requestAnimationFrame(run);
  else setTimeout(run, 0);
}

/** Resolve every undecided hunk in the bulk scope of a path after confirmation. */
function keepAll({ kind, activePath, session, decisions, resolveHunk }: KeepAllOptions): void {
  const label = kind === 'local' ? 'your' : 'their';
  if (!window.confirm(`Keep all ${label} changes for this manuscript?`)) return;
  const ids = undecidedInScope(session, decisions, bulkScope(activePath));
  for (const id of ids) void resolveHunk(id, { kind });
}

/** Build the shared navigation and action handlers for one render. */
function createController(options: ControllerOptions): MergeController {
  const { activePath, openFile, session, decisions, resolveHunk } = options;
  const { finishMerge, abortMerge, currentHunkId, setCurrentHunkId } = options;
  const progress = mergeProgress(session, decisions);
  const remaining = progress.total - progress.resolved;
  const jump = (direction: 'next' | 'prev'): void => {
    const target =
      direction === 'next'
        ? nextConflict(session, decisions, currentHunkId)
        : prevConflict(session, decisions, currentHunkId);
    if (target === null) return;
    setCurrentHunkId(target.hunkId);
    openFile(openTargetFor(target.path));
    scrollAfterFrame(target.hunkId);
  };
  const keep = (kind: 'local' | 'remote'): void =>
    keepAll({ kind, activePath, session, decisions, resolveHunk });
  const cancelMerge = (): void => {
    if (!window.confirm('Cancel this merge and restore the previous branch?')) return;
    void abortMerge?.();
  };
  const finish = (): void => {
    if (remaining > 0) return;
    void finishMerge?.();
  };
  return { progress, remaining, jump, keep, cancelMerge, finish };
}

/** Props for the compact action sheet. */
interface ActionsSheetProps {
  onKeepAll: (kind: 'local' | 'remote') => void;
  onCancelMerge: () => void;
  onClose: () => void;
}

/** Bottom sheet with bulk merge actions for narrow viewports. */
function MergeActionsSheet({ onKeepAll, onCancelMerge, onClose }: ActionsSheetProps) {
  const item =
    'min-h-11 w-full rounded-md border border-gray-300 bg-white px-3 py-2 text-left text-sm text-gray-700 hover:bg-gray-100';
  return (
    <div className="fixed inset-0 z-50 flex items-end bg-black/40" onClick={onClose}>
      <div
        role="dialog"
        aria-label="Merge actions"
        className="w-full rounded-t-lg bg-white p-3 pb-[calc(0.75rem+env(safe-area-inset-bottom))]"
        onClick={(event) => event.stopPropagation()}
      >
        <div className="flex flex-col gap-2">
          <button type="button" className={item} onClick={() => onKeepAll('local')}>
            Keep all yours (this manuscript)
          </button>
          <button type="button" className={item} onClick={() => onKeepAll('remote')}>
            Keep all theirs (this manuscript)
          </button>
          <button type="button" className={item} onClick={onCancelMerge}>
            Cancel merge
          </button>
        </div>
      </div>
    </div>
  );
}

/** Previous, progress and next controls for the compact bar. */
function CompactNav({ controller }: MergeBarViewProps) {
  const { progress, jump } = controller;
  return (
    <div className="flex items-center gap-2">
      <button type="button" aria-label="Previous conflict" className={BUTTON_CLASS} onClick={() => jump('prev')}>
        ‹
      </button>
      <button type="button" className={BUTTON_CLASS} onClick={() => jump('next')}>
        {progress.resolved} / {progress.total}
      </button>
      <button type="button" aria-label="Next conflict" className={BUTTON_CLASS} onClick={() => jump('next')}>
        ›
      </button>
    </div>
  );
}

/** Actions row for the wide merge bar. */
function WideActions({ controller }: MergeBarViewProps) {
  const { jump, keep, cancelMerge, finish, remaining } = controller;
  return (
    <div className="ml-auto flex flex-wrap items-center gap-2">
      <button type="button" className={BUTTON_CLASS} onClick={() => jump('prev')}>
        Prev
      </button>
      <button type="button" className={BUTTON_CLASS} onClick={() => jump('next')}>
        Next
      </button>
      <div className="flex items-center gap-2">
        <span className="text-gray-600">This manuscript:</span>
        <button type="button" className={BUTTON_CLASS} onClick={() => keep('local')}>
          Keep all yours
        </button>
        <button type="button" className={BUTTON_CLASS} onClick={() => keep('remote')}>
          Keep all theirs
        </button>
      </div>
      <button type="button" className={BUTTON_CLASS} onClick={cancelMerge}>
        Cancel merge
      </button>
      <button
        type="button"
        className="min-h-9 rounded-md bg-gray-900 px-3 py-1 text-sm text-white hover:bg-gray-800 disabled:cursor-not-allowed disabled:opacity-50"
        disabled={remaining > 0}
        onClick={finish}
      >
        Finish merge
      </button>
    </div>
  );
}

/** Full-width toolbar shown on wide viewports. */
function WideMergeBar({ controller }: MergeBarViewProps) {
  const { progress, remaining } = controller;
  return (
    <div
      data-testid="merge-bar"
      className="sticky top-0 z-30 flex flex-wrap items-center gap-2 border-b border-amber-300 bg-amber-50 px-3 py-2 text-sm text-gray-800"
    >
      <span className="font-medium">Merging changes from GitHub</span>
      <span className="text-gray-600">·</span>
      <span data-testid="merge-progress" className="text-gray-700">
        {progress.resolved} of {progress.total} resolved
      </span>
      <WideActions controller={controller} />
      {remaining > 0 && <span className="text-xs text-gray-600">Resolve {remaining} more</span>}
    </div>
  );
}

/** Slim strip and fixed bottom bar shown on narrow viewports. */
function CompactMergeBar({ controller, keyboardOpen }: CompactViewProps) {
  const { remaining, finish, keep, cancelMerge } = controller;
  const [sheetOpen, setSheetOpen] = useState(false);
  return (
    <>
      <div className="sticky top-0 z-30 flex items-center border-b border-gray-200 bg-white px-3 py-1 text-sm text-gray-700">
        Merging changes from GitHub
      </div>
      {!keyboardOpen && (
        <div
          data-testid="merge-bar-compact"
          className="fixed inset-x-0 bottom-0 z-40 flex items-center justify-between gap-2 border-t border-gray-200 bg-white px-3 py-2 pb-[env(safe-area-inset-bottom)]"
        >
          <CompactNav controller={controller} />
          <div className="flex items-center gap-2">
            <button
              type="button"
              aria-label="Merge actions"
              className={BUTTON_CLASS}
              onClick={() => setSheetOpen(true)}
            >
              ⋯
            </button>
            <button type="button" className={BUTTON_CLASS} disabled={remaining > 0} onClick={finish}>
              Finish
            </button>
          </div>
        </div>
      )}
      {sheetOpen && (
        <MergeActionsSheet
          onKeepAll={(kind) => {
            setSheetOpen(false);
            keep(kind);
          }}
          onCancelMerge={() => {
            setSheetOpen(false);
            cancelMerge();
          }}
          onClose={() => setSheetOpen(false)}
        />
      )}
    </>
  );
}

/** Render the merge bar for the pending session, or nothing without a session. */
export function MergeBar({ activePath, openFile }: MergeBarProps) {
  const { session, decisions, resolveHunk, finishMerge, abortMerge } = useConflictContext();
  const [currentHunkId, setCurrentHunkId] = useState<string | null>(null);
  const narrow = useMediaQuery(NARROW_QUERY);
  const keyboardOpen = useVirtualKeyboard().open;

  if (session === null) return null;

  const controller = createController({
    activePath,
    openFile,
    session,
    decisions,
    resolveHunk,
    finishMerge,
    abortMerge,
    currentHunkId,
    setCurrentHunkId,
  });
  if (narrow) return <CompactMergeBar controller={controller} keyboardOpen={keyboardOpen} />;
  return <WideMergeBar controller={controller} />;
}
