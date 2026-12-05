/**
 * Block header: the title row with the H1 title, level-1 warning badge,
 * word count, save status, optional section comment and delete buttons.
 */
import { useState, useSyncExternalStore } from 'react';
import { ChevronDown, MessageSquarePlus, Trash2 } from 'lucide-react';
import { blockFileName } from '@opendraft/schema';
import type { SaveStatus } from '../components/AppHeader';
import { InlineEditField } from '../components/InlineEditField';
import { ReviewComposer } from '../review/ReviewComposer';
import type { DraftItemInput } from '../review/draft-store';
import { useReviewContext } from '../review/review-context';
import type { UseReviewResult } from '../review/use-review';
import { useReadOnly } from './read-only-context';

/** Per-block level-1 warnings reported by mounted bodies, keyed by short name. */
const level1Warnings = new Map<string, boolean>();
/** Listeners notified when any block's level-1 warning changes. */
const level1Listeners = new Set<() => void>();

/**
 * Whether a loaded body carries a level-1 heading outside a fenced code block.
 *
 * @param body - Loaded block body text.
 * @returns True when the body contains a level-1 heading.
 */
function bodyHasLevel1(body: string): boolean {
  let fence: string | null = null;
  for (const line of body.split('\n')) {
    const trimmed = line.trimStart();
    if (fence !== null) {
      if (trimmed.startsWith(fence)) fence = null;
      continue;
    }
    const open = trimmed.match(/^(```|~~~)/);
    if (open) {
      fence = open[1];
      continue;
    }
    if (/^ {0,3}# /.test(line)) return true;
  }
  return false;
}

/**
 * Report a block's loaded body so the header can warn on a level-1 heading.
 *
 * @param short - Block short name the body belongs to.
 * @param body - Loaded body text with the canonical heading stripped.
 */
export function reportLoadedBody(short: string, body: string): void {
  const hasLevel1 = bodyHasLevel1(body);
  if ((level1Warnings.get(short) ?? false) === hasLevel1) return;
  level1Warnings.set(short, hasLevel1);
  level1Listeners.forEach((listener) => listener());
}

/**
 * Subscribe to level-1 warning changes.
 *
 * @param listener - Called after any block's warning changes.
 * @returns An unsubscribe function.
 */
function subscribeLevel1Warning(listener: () => void): () => void {
  level1Listeners.add(listener);
  return () => {
    level1Listeners.delete(listener);
  };
}

/** Save-status labels, mirroring the app header indicator. */
const SAVE_LABEL: Record<SaveStatus, string> = { saved: 'Saved', saving: 'Saving', error: 'Save failed' };

/** Props for {@link BlockHeader}. */
export interface BlockHeaderProps {
  /** Block short name — the file name without `.qmd`. */
  short: string;
  /** Section title rendered as the header H1. */
  title: string;
  /** Whether the block body is collapsed. */
  collapsed: boolean;
  /** Flip the collapsed state; wired to the disclosure toggle. */
  onToggle: () => void;
  /** Word count of the section body. */
  wordCount: number;
  /** Autosave state shown next to the word count. */
  saveStatus: SaveStatus;
  /** Open the delete confirmation for this block's section. */
  onOverflow?: () => void;
  /** Save an edited header title; renders a static H1 when omitted. */
  onTitleSave?: (title: string) => void | Promise<void>;
}

/** Amber badge shown while the loaded body contains a level-1 heading. */
function Level1Badge() {
  return (
    <span
      data-testid="level-1-warning-badge"
      title="Body contains a level-1 heading"
      className="rounded-full bg-amber-100 px-2 py-0.5 text-xs font-medium text-amber-800"
    >
      H1 in body
    </span>
  );
}

/** Block-title typography, outranking every body heading. */
const BLOCK_TITLE_TEXT_CLASS =
  'text-[1.625rem] sm:text-3xl font-bold leading-tight font-(family-name:--crepe-font-title)';

/** Header title: inline editor, or a static H1 without a save handler. */
function HeaderTitle({
  title,
  onTitleSave,
}: {
  title: string;
  onTitleSave?: (title: string) => void | Promise<void>;
}) {
  if (onTitleSave === undefined) {
    return <h1 className={`flex-1 truncate text-gray-900 ${BLOCK_TITLE_TEXT_CLASS}`}>{title}</h1>;
  }
  return (
    <span className="min-w-0 flex-1">
      <InlineEditField
        value={title}
        label="Section title"
        testId="block-title"
        onSave={onTitleSave}
        textClassName={BLOCK_TITLE_TEXT_CLASS}
      />
    </span>
  );
}

/** Word count and save status shown right of the title. */
function HeaderStatus({ wordCount, saveStatus }: { wordCount: number; saveStatus: SaveStatus }) {
  return (
    <>
      <span className="text-xs text-gray-500">
        {wordCount} {wordCount === 1 ? 'word' : 'words'}
      </span>
      <span role="status" aria-live="polite" className="text-xs text-gray-600">
        {SAVE_LABEL[saveStatus]}
      </span>
    </>
  );
}

/**
 * Review state of the enclosing provider, or `null` outside one.
 *
 * @returns The shared review state, or `null`.
 */
function useOptionalReview(): UseReviewResult | null {
  try {
    return useReviewContext();
  } catch {
    return null;
  }
}

/** Section-level comment button that opens a file-only composer. */
function SectionCommentButton({ composing, onClick }: { composing: boolean; onClick: () => void }) {
  return (
    <button
      type="button"
      aria-label="Comment on section"
      aria-expanded={composing}
      onClick={onClick}
      className="inline-flex items-center justify-center rounded-md p-1 text-gray-500 hover:bg-gray-100"
    >
      <MessageSquarePlus aria-hidden="true" className="h-4 w-4" />
    </button>
  );
}

/** Props for {@link HeaderRow}. */
interface HeaderRowProps {
  title: string;
  collapsed: boolean;
  onToggle: () => void;
  wordCount: number;
  saveStatus: SaveStatus;
  onOverflow?: () => void;
  onTitleSave?: (title: string) => void | Promise<void>;
  readOnly: boolean;
  hasLevel1Warning: boolean;
  reviewVisible: boolean;
  composing: boolean;
  onToggleComposer: () => void;
}

/** The header toolbar: toggle, title, status, comment, delete. */
function HeaderRow(props: HeaderRowProps) {
  const { title, collapsed, onToggle, wordCount, saveStatus, onOverflow, onTitleSave } = props;
  const { readOnly, hasLevel1Warning, reviewVisible, composing, onToggleComposer } = props;
  return (
    <header className="flex items-center gap-2 border-b border-gray-200 px-3 py-2">
      <button
        type="button"
        aria-label={`${title} section`}
        aria-expanded={!collapsed}
        onClick={onToggle}
        className="inline-flex items-center justify-center rounded-md p-1 text-gray-500 hover:bg-gray-100"
      >
        <ChevronDown
          aria-hidden="true"
          className={`h-4 w-4 transition-transform ${collapsed ? '-rotate-90' : ''}`}
        />
      </button>
      <HeaderTitle title={title} onTitleSave={readOnly ? undefined : onTitleSave} />
      {hasLevel1Warning && <Level1Badge />}
      <HeaderStatus wordCount={wordCount} saveStatus={saveStatus} />
      {reviewVisible && <SectionCommentButton composing={composing} onClick={onToggleComposer} />}
      {!readOnly && (
        <button
          type="button"
          aria-label="Delete section"
          onClick={onOverflow}
          className="inline-flex items-center justify-center rounded-md p-1 text-gray-500 hover:bg-gray-100"
        >
          <Trash2 aria-hidden="true" className="h-4 w-4" />
        </button>
      )}
    </header>
  );
}

/** Inline composer anchored to the whole block file. */
function SectionComposer({
  file,
  onAdd,
  onCancel,
}: {
  file: string;
  onAdd: (input: DraftItemInput) => void;
  onCancel: () => void;
}) {
  return (
    <div className="border-b border-gray-200 px-3 py-2">
      <ReviewComposer anchor={{ file }} onAdd={onAdd} onCancel={onCancel} />
    </div>
  );
}

/**
 * Header row of one block.
 *
 * @param props - See {@link BlockHeaderProps}.
 * @returns The header markup.
 */
export function BlockHeader({
  short,
  title,
  collapsed,
  onToggle,
  wordCount,
  saveStatus,
  onOverflow,
  onTitleSave,
}: BlockHeaderProps) {
  const readOnly = useReadOnly();
  const review = useOptionalReview();
  const [composing, setComposing] = useState(false);
  const hasLevel1Warning = useSyncExternalStore(
    subscribeLevel1Warning,
    () => level1Warnings.get(short) ?? false,
    () => false,
  );
  const add = (input: DraftItemInput): void => {
    review?.addItem(input);
    setComposing(false);
  };
  return (
    <div data-testid="block-header-shell">
      <HeaderRow
        title={title}
        collapsed={collapsed}
        onToggle={onToggle}
        wordCount={wordCount}
        saveStatus={saveStatus}
        onOverflow={onOverflow}
        onTitleSave={onTitleSave}
        readOnly={readOnly}
        hasLevel1Warning={hasLevel1Warning}
        reviewVisible={review !== null}
        composing={composing}
        onToggleComposer={() => setComposing((open) => !open)}
      />
      {review !== null && composing && (
        <SectionComposer
          file={`blocks/${blockFileName(short)}`}
          onAdd={add}
          onCancel={() => setComposing(false)}
        />
      )}
    </div>
  );
}
