import { useEffect, useRef, useState } from 'react';
import type { EditorView } from '@codemirror/view';
import {
  UNAVAILABLE_COMMANDS,
  loadMilkdownCommands,
  loadSourceCommands,
} from '../editor-commands/loader';
import type { EditorCommands } from '../editor-commands/types';

/**
 * Pick the editor-agnostic command set for the current editing mode:
 * Milkdown commands bound to the active (most recently focused) block
 * editor in WYSIWYG mode, CodeMirror source commands (undo/redo only,
 * `canFormat` false) in source mode.
 *
 * Both command modules load through dynamic imports, so the editor shell
 * carries neither editor stack until it renders. Until the Milkdown set
 * resolves — in practice the same window in which the lazy block editor
 * mounts — the toolbar gets {@link UNAVAILABLE_COMMANDS}. The source set
 * is requested only once source mode is selected.
 *
 * @param mode - Current editing mode.
 * @param getView - Returns the source CodeMirror view, or null when unmounted.
 * @returns The command set bound to the active surface.
 */
export function useEditorCommands(
  mode: 'wysiwyg' | 'source',
  getView: () => EditorView | null,
): EditorCommands {
  const [milkdown, setMilkdown] = useState<EditorCommands | null>(null);
  const [source, setSource] = useState<EditorCommands | null>(null);
  const getViewRef = useRef(getView);
  getViewRef.current = getView;

  useEffect(() => {
    let live = true;
    void loadMilkdownCommands().then((commands) => {
      if (live) setMilkdown(commands);
    });
    return () => {
      live = false;
    };
  }, []);

  useEffect(() => {
    if (mode !== 'source') return undefined;
    let live = true;
    void loadSourceCommands(() => getViewRef.current()).then((commands) => {
      if (live) setSource(commands);
    });
    return () => {
      live = false;
    };
  }, [mode]);

  if (mode === 'source') return source ?? UNAVAILABLE_COMMANDS;
  return milkdown ?? UNAVAILABLE_COMMANDS;
}
