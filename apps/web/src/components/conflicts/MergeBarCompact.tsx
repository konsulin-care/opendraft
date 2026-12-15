/**
 * Compact merge bar for narrow viewports: a slim top strip and a fixed bottom
 * action bar that hides while the on-screen keyboard is open.
 */
import { useState } from 'react';
import type { ReactNode } from 'react';
import { useVirtualKeyboard } from '../../hooks/useVirtualKeyboard';
import { MergeActionsSheet } from './MergeActionsSheet';

/** Shared state and handlers used by both merge bar layouts. */
export interface MergeController {
  /** Resolved and total conflict counts. */
  progress: { resolved: number; total: number };
  /** Number of hunks still waiting for a decision. */
  remaining: number;
  /** Jump to the next or previous undecided conflict. */
  jump: (direction: 'next' | 'prev') => void;
  /** Keep all undecided hunks of the active manuscript for one side. */
  keep: (kind: 'local' | 'remote') => void;
  /** Cancel the merge after confirmation. */
  cancelMerge: () => void;
  /** Finish the merge when every hunk is decided. */
  finish: () => void;
}

/** Props for {@link MergeBarCompact}. */
export interface MergeBarCompactProps {
  /** Shared navigation and action handlers. */
  controller: MergeController;
}

const BUTTON_CLASS =
  'min-h-11 rounded-md border border-gray-300 bg-white px-3 py-1 text-sm text-gray-700 hover:bg-gray-100 disabled:cursor-not-allowed disabled:opacity-50';

/** Slim top strip shown above the compact merge controls. */
function CompactStrip(): ReactNode {
  return (
    <div className="sticky top-0 z-30 flex items-center border-b border-gray-200 bg-white px-3 py-1 text-sm text-gray-700">
      Merging changes from GitHub
    </div>
  );
}

/** Props for the compact bottom bar. */
interface CompactBottomBarProps {
  controller: MergeController;
  onMore: () => void;
}

/** Fixed bottom bar with navigation, actions and finish controls. */
function CompactBottomBar({ controller, onMore }: CompactBottomBarProps): ReactNode {
  const { progress, remaining, jump, finish } = controller;
  return (
    <div
      data-testid="merge-bar-compact"
      className="fixed inset-x-0 bottom-0 z-40 flex items-center justify-between gap-2 border-t border-gray-200 bg-white px-3 py-2 pb-[env(safe-area-inset-bottom)]"
    >
      <div className="flex items-center gap-2">
        <button
          type="button"
          aria-label="Previous conflict"
          className={BUTTON_CLASS}
          onClick={() => jump('prev')}
        >
          ‹
        </button>
        <button type="button" className={BUTTON_CLASS} onClick={() => jump('next')}>
          {progress.resolved} / {progress.total}
        </button>
        <button
          type="button"
          aria-label="Next conflict"
          className={BUTTON_CLASS}
          onClick={() => jump('next')}
        >
          ›
        </button>
      </div>
      <div className="flex items-center gap-2">
        <button
          type="button"
          aria-label="More merge actions"
          className={BUTTON_CLASS}
          onClick={onMore}
        >
          ⋯
        </button>
        <button type="button" className={BUTTON_CLASS} disabled={remaining > 0} onClick={finish}>
          Finish
        </button>
      </div>
    </div>
  );
}

/**
 * Render the compact merge bar with its bottom action sheet.
 *
 * @param props - Controller shared with the wide layout.
 * @returns The slim top strip, fixed bottom bar and optional sheet.
 */
export function MergeBarCompact({ controller }: MergeBarCompactProps): ReactNode {
  const { keep, cancelMerge } = controller;
  const keyboardOpen = useVirtualKeyboard().open;
  const [sheetOpen, setSheetOpen] = useState(false);
  return (
    <>
      <CompactStrip />
      {!keyboardOpen && (
        <CompactBottomBar controller={controller} onMore={() => setSheetOpen(true)} />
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
