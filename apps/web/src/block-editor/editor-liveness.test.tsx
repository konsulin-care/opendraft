// @vitest-environment jsdom
/**
 * Editor liveness guard tests: a block editor's ProseMirror view outlives its
 * usable Milkdown context during teardown. `EditorView.destroy()` keeps
 * `isDestroyed` false until every plugin view is gone, while Milkdown has
 * already removed `editorState`, so dispatches must key off the owning
 * editor's status instead.
 */
import { describe, expect, it } from 'vitest';
import { useRef } from 'react';
import { render } from '@testing-library/react';
import { EditorStatus, editorViewCtx } from '@milkdown/kit/core';
import type { Editor } from '@milkdown/kit/core';
import type { EditorView } from '@milkdown/kit/prose/view';
import type { Transaction } from '@milkdown/kit/prose/state';
import { MemoryWorkspace } from '@opendraft/workspace';
import type { WorkspaceAdapter } from '@opendraft/workspace';
import { createCrepeConfig, useEditorWiring } from '../components/crepe-config';
import type { DebouncedSaver } from '../components/editor/autosave';
import { dispatchToView, isEditorViewLive, trackEditorView } from './editor-liveness';

/** Block short used by the wiring probe. */
const SHORT = 'methods';

/** Stable no-op surface-sync callback. */
const NOOP_SYNC = () => undefined;

/** Mutable stand-in for a Milkdown editor, exposing only its status. */
interface StubEditor {
  status: EditorStatus;
}

/** Create a stub editor whose status a test can flip. */
function stubEditor(status: EditorStatus = EditorStatus.Created): StubEditor {
  return { status };
}

/** Fake view recording every dispatched transaction. */
function fakeView(isDestroyed = false): { view: EditorView; dispatched: Transaction[] } {
  const dispatched: Transaction[] = [];
  const view = { isDestroyed, dispatch: (tr: Transaction) => dispatched.push(tr) };
  return { view: view as unknown as EditorView, dispatched };
}

/** Transaction stand-in; the guard only reads the view, never the content. */
const TR = {} as Transaction;

/** Saver stand-in; the wiring only stores the handle. */
function fakeSaver(): DebouncedSaver {
  return { setPath: () => undefined, schedule: () => undefined, flush: () => undefined };
}

/** Probe running the block-editor wiring effect over one Crepe editor. */
function WiringProbe(props: { editor: Editor; workspace: WorkspaceAdapter; saver: DebouncedSaver }) {
  const editorRef = useRef<Editor | null>(null);
  useEditorWiring({
    loading: false, short: SHORT, get: () => props.editor, workspace: props.workspace,
    editorRef, saver: props.saver, syncContent: NOOP_SYNC,
  });
  return null;
}

interface WiredCrepe {
  crepe: ReturnType<typeof createCrepeConfig>;
  surface: EditorView;
  unmount: () => void;
  cleanup: () => Promise<void>;
}

/**
 * Create a Crepe editor with the block-body config and run the block editor
 * wiring effect over it.
 *
 * @returns The created crepe, its surface view and the teardown handles.
 */
async function mountWiredCrepe(): Promise<WiredCrepe> {
  const root = document.createElement('div');
  document.body.appendChild(root);
  const workspace: WorkspaceAdapter = new MemoryWorkspace();
  const crepe = createCrepeConfig({
    root, defaultValue: 'Body text.\n', workspace, onStateChangeRef: { current: () => undefined },
  });
  await crepe.create();
  const surface = crepe.editor.action((ctx) => ctx.get(editorViewCtx));
  const { unmount } = render(
    <WiringProbe editor={crepe.editor} workspace={workspace} saver={fakeSaver()} />,
  );
  return { crepe, surface, unmount, cleanup: async () => { unmount(); root.remove(); } };
}

describe('editor liveness', () => {
  it('reports no liveness while the editor tears down but its view survives', () => {
    const { view } = fakeView();
    const editor = stubEditor();
    trackEditorView(view, editor);

    expect(isEditorViewLive(view)).toBe(true);

    // Milkdown removes editorState before it destroys the view.
    editor.status = EditorStatus.OnDestroy;
    expect(view.isDestroyed).toBe(false);
    expect(isEditorViewLive(view)).toBe(false);
  });

  it('dispatches only to live views', () => {
    const tearingDown = fakeView();
    trackEditorView(tearingDown.view, stubEditor(EditorStatus.OnDestroy));
    dispatchToView(tearingDown.view, TR);
    expect(tearingDown.dispatched).toHaveLength(0);

    const live = fakeView();
    trackEditorView(live.view, stubEditor());
    dispatchToView(live.view, TR);
    expect(live.dispatched).toEqual([TR]);

    const untrackedLive = fakeView();
    dispatchToView(untrackedLive.view, TR);
    expect(untrackedLive.dispatched).toEqual([TR]);

    const untrackedDestroyed = fakeView(true);
    dispatchToView(untrackedDestroyed.view, TR);
    expect(untrackedDestroyed.dispatched).toHaveLength(0);
  });

  it('registers the editor surface view from the block editor wiring', async () => {
    const { crepe, surface, cleanup } = await mountWiredCrepe();
    expect(isEditorViewLive(surface)).toBe(true);

    // An unregistered view would still look alive in this window.
    const teardown = crepe.destroy();
    expect(surface.isDestroyed).toBe(false);
    expect(isEditorViewLive(surface)).toBe(false);

    await teardown;
    await cleanup();
  });
});
