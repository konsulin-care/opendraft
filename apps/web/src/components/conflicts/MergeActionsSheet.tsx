/**
 * Bottom sheet with bulk merge actions for narrow viewports.
 */
import type { ReactNode } from 'react';

/** Props for {@link MergeActionsSheet}. */
export interface MergeActionsSheetProps {
  /** Keep every undecided hunk of the active manuscript for one side. */
  onKeepAll: (kind: 'local' | 'remote') => void;
  /** Abort the merge after confirmation. */
  onCancelMerge: () => void;
  /** Dismiss the sheet without choosing an action. */
  onClose: () => void;
}

const ITEM_CLASS =
  'min-h-11 w-full rounded-md border border-gray-300 bg-white px-3 py-2 text-left text-sm text-gray-700 hover:bg-gray-100';

/**
 * Render the merge actions bottom sheet.
 *
 * @param props - Action callbacks and dismiss handler.
 * @returns The sheet overlay element.
 */
export function MergeActionsSheet({
  onKeepAll,
  onCancelMerge,
  onClose,
}: MergeActionsSheetProps): ReactNode {
  return (
    <div className="fixed inset-0 z-50 flex items-end bg-black/40" onClick={onClose}>
      <div
        role="dialog"
        aria-label="Merge actions"
        className="w-full rounded-t-lg bg-white p-3 pb-[calc(0.75rem+env(safe-area-inset-bottom))]"
        onClick={(event) => event.stopPropagation()}
      >
        <div className="flex flex-col gap-2">
          <button type="button" className={ITEM_CLASS} onClick={() => onKeepAll('local')}>
            Keep all yours (this manuscript)
          </button>
          <button type="button" className={ITEM_CLASS} onClick={() => onKeepAll('remote')}>
            Keep all theirs (this manuscript)
          </button>
          <button type="button" className={ITEM_CLASS} onClick={onCancelMerge}>
            Cancel merge
          </button>
        </div>
      </div>
    </div>
  );
}
