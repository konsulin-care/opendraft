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
 * carries neither editor stack until it renders. Each set is requested only
 * once its mode is selected: the Milkdown set in `wysiwyg` mode (resolving
 * while the lazy block editor mounts) and the source set in `source` mode.
 * Until the active mode's set resolves the toolbar gets
 * {@link UNAVAILABLE_COMMANDS}. A failed command-chunk load also degrades to
 * {@link UNAVAILABLE_COMMANDS} instead of an unhandled rejection.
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
    if (mode !== 'wysiwyg') return undefined;
    let live = true;
    void loadMilkdownCommands()
      .catch(() => UNAVAILABLE_COMMANDS)
      .then((commands) => {
        if (live) setMilkdown(commands);
      });
    return () => {
      live = false;
    };
  }, [mode]);

  useEffect(() => {
    if (mode !== 'source') return undefined;
    let live = true;
    void loadSourceCommands(() => getViewRef.current())
      .catch(() => UNAVAILABLE_COMMANDS)
      .then((commands) => {
        if (live) setSource(commands);
      });
    return () => {
      live = false;
    };
  }, [mode]);

  if (mode === 'source') return source ?? UNAVAILABLE_COMMANDS;
  return milkdown ?? UNAVAILABLE_COMMANDS;
}
