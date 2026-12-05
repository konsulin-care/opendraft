/**
 * Desktop-only draft mode chip.
 *
 * The header shows the shared review mode (Editing or Suggesting) right before
 * the main draft action from `md` up, where the details panel is not rendered.
 * Opening the chip reveals the mode menu, the "Show comments" switch and the
 * read-only draft status. Below `md` the panel carries the same information, so
 * the chip stays hidden instead of competing for the narrow row.
 */

import { useEffect, useRef, useState } from 'react';
import type { RefObject } from 'react';
import { Check, ChevronDown, MessageSquareDiff, PencilLine } from 'lucide-react';
import type { HeaderStatus } from '../../hooks/draft-header-status';
import { useEditorMode } from '../../review/editor-mode';
import type { EditorMode } from '../../review/editor-mode';
import type { SaveStatus } from '../AppHeader';

/** Props for {@link DraftStateChip}. */
export interface DraftStateChipProps {
  /** Draft status supplying the read-only menu text and attention flag. */
  status?: HeaderStatus;
  /** Current autosave state; a failure turns the attention dot red. */
  saveStatus: SaveStatus;
}

const CHIP =
  'inline-flex min-h-6 max-w-[16rem] shrink-0 items-center gap-1 truncate rounded-full border px-2 text-xs font-medium focus-visible:outline focus-visible:outline-2 focus-visible:outline-gray-500';

const MENU =
  'absolute right-0 top-full z-50 mt-1 w-52 rounded-md border border-gray-200 bg-white p-1 text-left shadow-lg';

const MENU_ITEM =
  'flex w-full items-center gap-2 rounded px-2 py-1.5 text-sm text-gray-700 hover:bg-gray-100';

/**
 * Pick the chip label for the current review mode.
 *
 * @param mode - Shared review mode.
 * @returns `Suggesting` for suggesting mode, `Editing` otherwise.
 */
function modeLabel(mode: EditorMode): string {
  return mode === 'suggesting' ? 'Suggesting' : 'Editing';
}

/**
 * Close the menu on an outside pointer press or an Escape key.
 *
 * @param open - Whether the menu is currently open.
 * @param close - Called when the menu should close.
 * @param ref - Wrapper element whose descendants keep the menu open.
 * @returns Nothing.
 */
function useMenuDismiss(
  open: boolean,
  close: () => void,
  ref: RefObject<HTMLDivElement | null>,
): void {
  useEffect(() => {
    if (!open) return undefined;
    const onPointerDown = (event: Event): void => {
      const target = event.target;
      if (target instanceof Node && ref.current?.contains(target)) return;
      close();
    };
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') close();
    };
    document.addEventListener('pointerdown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [open, close, ref]);
}

/** Props for {@link ChipButton}. */
interface ChipButtonProps {
  /** Mode label shown beside the icon. */
  label: string;
  /** Whether suggesting mode is active. */
  suggesting: boolean;
  /** Whether the draft needs attention. */
  attention: boolean;
  /** Whether the last save failed. */
  error: boolean;
  /** Whether the menu is open. */
  open: boolean;
  /** Tooltip text, falling back to the draft status. */
  title: string;
  /** Called when the chip is pressed. */
  onToggle: () => void;
}

/**
 * Render the mode-only chip button with its icon, dot and chevron.
 *
 * @param props - See {@link ChipButtonProps}.
 * @returns The chip button.
 */
function ChipButton(props: ChipButtonProps) {
  const Icon = props.suggesting ? MessageSquareDiff : PencilLine;
  return (
    <button
      type="button"
      data-testid="draft-state"
      title={props.title}
      aria-haspopup="menu"
      aria-expanded={props.open}
      onClick={props.onToggle}
      className={`${CHIP} ${
        props.suggesting
          ? 'border-green-700 bg-gray-100 text-green-700'
          : 'border-gray-300 bg-gray-100 text-gray-700'
      }`}
    >
      <Icon className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
      <span>{props.label}</span>
      {(props.attention || props.error) && (
        <span
          data-testid="draft-state-dot"
          aria-hidden="true"
          className={`h-1.5 w-1.5 shrink-0 rounded-full ${
            props.error ? 'bg-red-600' : 'bg-amber-500'
          }`}
        />
      )}
      <ChevronDown className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
    </button>
  );
}

/** Props for {@link ModeItem}. */
interface ModeItemProps {
  /** Mode this item switches to. */
  item: EditorMode;
  /** Currently selected mode. */
  current: EditorMode;
  /** Called when the item is pressed. */
  onSelect: (mode: EditorMode) => void;
}

/**
 * Render one mode entry in the chip menu.
 *
 * @param props - See {@link ModeItemProps}.
 * @returns The menu item button.
 */
function ModeItem({ item, current, onSelect }: ModeItemProps) {
  return (
    <button type="button" role="menuitem" onClick={() => onSelect(item)} className={MENU_ITEM}>
      <Check
        className={`h-3.5 w-3.5 shrink-0 ${item === current ? 'text-green-700' : 'invisible'}`}
        aria-hidden="true"
      />
      {modeLabel(item)}
    </button>
  );
}

/** Props for {@link CommentsSwitch}. */
interface CommentsSwitchProps {
  /** Whether review comments are visible. */
  checked: boolean;
  /** Called when the switch is pressed. */
  onToggle: () => void;
}

/**
 * Render the Show comments switch in the chip menu.
 *
 * @param props - See {@link CommentsSwitchProps}.
 * @returns The switch button.
 */
function CommentsSwitch({ checked, onToggle }: CommentsSwitchProps) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      onClick={onToggle}
      className={MENU_ITEM}
    >
      <span
        aria-hidden="true"
        className={`flex h-3.5 w-6 shrink-0 items-center rounded-full p-0.5 ${
          checked ? 'justify-end bg-green-700' : 'justify-start bg-gray-300'
        }`}
      >
        <span className="h-2.5 w-2.5 rounded-full bg-white" />
      </span>
      Show comments
    </button>
  );
}

/** Props for {@link ChipMenu}. */
interface ChipMenuProps {
  /** Currently selected mode. */
  mode: EditorMode;
  /** Whether review comments are visible. */
  showComments: boolean;
  /** Draft status supplying the read-only status text. */
  status?: HeaderStatus;
  /** Called when a mode item is pressed. */
  onSelectMode: (mode: EditorMode) => void;
  /** Called when the Show comments switch is pressed. */
  onToggleComments: () => void;
}

/**
 * Render the chip menu: both modes, the Show comments switch and the status.
 *
 * @param props - See {@link ChipMenuProps}.
 * @returns The menu surface.
 */
function ChipMenu({ mode, showComments, status, onSelectMode, onToggleComments }: ChipMenuProps) {
  return (
    <div role="menu" className={MENU}>
      {(['editing', 'suggesting'] as const).map((item) => (
        <ModeItem key={item} item={item} current={mode} onSelect={onSelectMode} />
      ))}
      <CommentsSwitch checked={showComments} onToggle={onToggleComments} />
      <p
        data-testid="draft-state-status"
        className="truncate border-t border-gray-200 px-2 pb-1 pt-1.5 text-xs text-gray-500"
      >
        {status?.draftLabel}
      </p>
    </div>
  );
}

/**
 * Render the draft mode chip with its menu.
 *
 * The chip itself shows only the mode label and icon, with an amber dot when
 * the draft status needs attention or a red dot when the last save failed. The
 * menu offers Editing, Suggesting (with a check on the current mode), the Show
 * comments switch and the read-only draft status text.
 *
 * @param props - See {@link DraftStateChipProps}.
 * @returns The mode chip and its optional menu.
 */
export function DraftStateChip({ status, saveStatus }: DraftStateChipProps) {
  const { mode, setMode, showComments, setShowComments } = useEditorMode();
  const [open, setOpen] = useState(false);
  const wrapperRef = useRef<HTMLDivElement | null>(null);
  const suggesting = mode === 'suggesting';
  const label = modeLabel(mode);
  const close = (): void => setOpen(false);
  useMenuDismiss(open, close, wrapperRef);

  return (
    <div ref={wrapperRef} className="relative hidden shrink-0 md:inline-flex">
      <ChipButton
        label={label}
        suggesting={suggesting}
        attention={status?.attention === true}
        error={saveStatus === 'error'}
        open={open}
        title={status?.draftLabel ?? label}
        onToggle={() => setOpen((value) => !value)}
      />
      {open && (
        <ChipMenu
          mode={mode}
          showComments={showComments}
          status={status}
          onSelectMode={(item) => {
            setMode(item);
            setOpen(false);
          }}
          onToggleComments={() => setShowComments(!showComments)}
        />
      )}
    </div>
  );
}

export default DraftStateChip;
