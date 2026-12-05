import { editorViewCtx } from '@milkdown/kit/core';
import {
  MessageSquareDiff,
  MessageSquarePlus,
  PencilLine,
  Redo2,
  Undo2,
} from 'lucide-react';
import { getActiveBlockEditor } from '../caret-mode-switch';
import { triggerComment } from '../review/comment-command';
import { useEditorMode } from '../review/editor-mode';
import { ToolbarButton } from './ToolbarButton';
import type { EditorCommands } from '../editor-commands/types';

/** Props for {@link KeyboardBar}. */
export interface KeyboardBarProps {
  /** Command set bound to the active editor surface. */
  commands: EditorCommands;
  /** True while the on-screen keyboard is open; the bar renders nothing otherwise. */
  open: boolean;
  /** `innerHeight` minus `visualViewport.height`; the bar is fixed this far from the bottom. */
  bottomOffset: number;
  /** Which surface the bar drives: the editor adds Undo/Redo, the reader does not. */
  surface?: 'editor' | 'reader';
}

const BUTTON_CLASS =
  'inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-md focus-visible:outline focus-visible:outline-2 focus-visible:outline-gray-500';

/**
 * One-tap mode toggle for the shared review mode store. On the editor it
 * flips Editing and Suggesting with a pencil/diff icon. On the reader it
 * flips Suggesting and Commenting (never Editing), since a reader may only
 * review. The active review state is green and reports `aria-pressed`.
 *
 * @param props - Surface the button drives.
 * @returns The mode toggle button.
 */
function ModeButton({ surface }: { surface: 'editor' | 'reader' }) {
  const { mode, toggleMode, setMode } = useEditorMode();

  if (surface === 'reader') {
    const commenting = mode === 'commenting';
    const Icon = commenting ? MessageSquarePlus : MessageSquareDiff;
    return (
      <button
        type="button"
        aria-label="Mode"
        title={commenting ? 'Switch to suggesting' : 'Switch to commenting'}
        aria-pressed={commenting}
        className={`${BUTTON_CLASS} ${
          commenting ? 'bg-gray-100 text-green-700' : 'text-gray-600 hover:bg-gray-100'
        }`}
        onMouseDown={(event) => event.preventDefault()}
        onPointerDown={(event) => event.preventDefault()}
        onClick={() => setMode(commenting ? 'suggesting' : 'commenting')}
      >
        <Icon className="h-4 w-4" aria-hidden="true" />
      </button>
    );
  }

  const suggesting = mode === 'suggesting';
  const Icon = suggesting ? MessageSquareDiff : PencilLine;
  return (
    <button
      type="button"
      aria-label="Mode"
      title={suggesting ? 'Switch to editing' : 'Switch to suggesting'}
      aria-pressed={suggesting}
      className={`${BUTTON_CLASS} ${
        suggesting ? 'bg-gray-100 text-green-700' : 'text-gray-600 hover:bg-gray-100'
      }`}
      onMouseDown={(event) => event.preventDefault()}
      onPointerDown={(event) => event.preventDefault()}
      onClick={toggleMode}
    >
      <Icon className="h-4 w-4" aria-hidden="true" />
    </button>
  );
}

/**
 * Trigger the comment command of the currently active block editor. Does
 * nothing when no block editor is mounted.
 *
 * @returns Nothing.
 */
function openComment(): void {
  const editor = getActiveBlockEditor();
  if (editor === undefined) return;
  editor.action((ctx) => triggerComment(ctx.get(editorViewCtx)));
}

/**
 * On-screen keyboard action bar for mobile. Fixed at the bottom of the layout
 * viewport, `bottomOffset` pixels up so it sits above the software keyboard.
 * The editor surface renders Mode, Undo, Redo and Comment; the reader surface
 * renders only Mode and Comment and its mode button never reaches Editing.
 * The comment button anchors a comment at the active block editor's
 * selection. Renders nothing while the keyboard is closed.
 *
 * @param props - See {@link KeyboardBarProps}.
 * @returns The bar element, or null when the keyboard is closed.
 */
export function KeyboardBar({
  commands,
  open,
  bottomOffset,
  surface = 'editor',
}: KeyboardBarProps) {
  if (!open) return null;

  return (
    <div
      role="toolbar"
      aria-label="Keyboard bar"
      className="inset-x-0 z-40 flex items-center gap-1 border-t border-gray-200 bg-white px-2 py-1.5"
      style={{ position: 'fixed', bottom: bottomOffset }}
    >
      <ModeButton surface={surface} />
      {surface === 'editor' ? (
        <>
          <ToolbarButton label="Undo" icon={Undo2} onClick={commands.undo} />
          <ToolbarButton label="Redo" icon={Redo2} onClick={commands.redo} />
        </>
      ) : null}
      <ToolbarButton label="Comment" icon={MessageSquarePlus} onClick={openComment} />
    </div>
  );
}
