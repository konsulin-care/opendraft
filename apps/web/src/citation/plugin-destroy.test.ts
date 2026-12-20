// @vitest-environment jsdom
/**
 * Citation plugin teardown tests: the plugin view must not unmount its React
 * roots inside ProseMirror's plugin-view teardown, because a nested root
 * unmount flushes pending app effects into an editor whose context is gone.
 * Citation dispatches must also stop once the owning editor starts tearing
 * down.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { EditorState } from '@milkdown/kit/prose/state';
import { Schema } from '@milkdown/kit/prose/model';
import { EditorView } from '@milkdown/kit/prose/view';
import { EditorStatus } from '@milkdown/kit/core';
import type { WorkspaceAdapter } from '@opendraft/workspace';
import { trackEditorView } from '../block-editor/editor-liveness';
import { citationPluginKey, createCitationPlugin } from './plugin';
import { hideTooltip } from './citekey-interactions';

/** React roots the plugin creates, recorded by the mocked `createRoot`. */
const roots = vi.hoisted(() => ({ created: [] as { render: unknown; unmount: unknown }[] }));

vi.mock('react-dom/client', () => ({
  createRoot: () => {
    const root = { render: vi.fn(), unmount: vi.fn() };
    roots.created.push(root);
    return root;
  },
}));

vi.mock('./citekey-interactions', async (importOriginal) => {
  const actual = await importOriginal<typeof import('./citekey-interactions')>();
  return { ...actual, hideTooltip: vi.fn(actual.hideTooltip) };
});

const schema = new Schema({
  nodes: {
    doc: { content: 'block+', toDOM: () => ['div', 0] },
    paragraph: { group: 'block', content: 'inline*', toDOM: () => ['p', 0] },
    text: { group: 'inline', toDOM: () => ['span', 0] },
  },
});

/** Workspace the citation plugin reads references from. */
function workspace(): WorkspaceAdapter {
  return {
    readFile: vi.fn().mockResolvedValue(null),
    writeFile: vi.fn().mockResolvedValue(undefined),
    deleteFile: vi.fn().mockResolvedValue(undefined),
    listFiles: vi.fn().mockResolvedValue([]),
    listAll: vi.fn().mockResolvedValue([]),
  };
}

/** Mount a real editor view with the citation plugin. */
function mount(ws: WorkspaceAdapter = workspace()): EditorView {
  const doc = schema.nodes.doc.create(null, [schema.nodes.paragraph.create(null, [schema.text('See @')])]);
  const parent = document.createElement('div');
  document.body.appendChild(parent);
  const state = EditorState.create({ doc, plugins: [createCitationPlugin(ws)] });
  return new EditorView(parent, { state });
}

/** Let pending promise reactions settle without reaching the timer queue. */
async function flushMicrotasks(): Promise<void> {
  for (let index = 0; index < 8; index += 1) await Promise.resolve();
}

/** Let the deferred teardown timer run. */
async function nextMacrotask(): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, 0));
}

afterEach(() => {
  document.body.innerHTML = '';
  roots.created.length = 0;
  vi.mocked(hideTooltip).mockClear();
});

describe('citation plugin teardown', () => {
  it('keeps the React unmounts out of the synchronous destroy', async () => {
    const view = mount();
    const dropdown = roots.created[0] as { unmount: ReturnType<typeof vi.fn> };

    view.destroy();

    expect(dropdown.unmount).not.toHaveBeenCalled();
    expect(hideTooltip).not.toHaveBeenCalled();
    await nextMacrotask();
  });

  it('unmounts the dropdown root and hides the tooltip on the next macrotask', async () => {
    const view = mount();
    const dropdown = roots.created[0] as { unmount: ReturnType<typeof vi.fn> };

    view.destroy();
    await nextMacrotask();

    expect(dropdown.unmount).toHaveBeenCalledTimes(1);
    expect(hideTooltip).toHaveBeenCalled();
  });

  it('performs no citation transaction once the editor tears down', async () => {
    const view = mount();
    const stub = { status: EditorStatus.Created };
    trackEditorView(view, stub);
    const open = (): void => {
      view.dispatch(view.state.tr.setMeta(citationPluginKey, {
        type: 'OPEN_CITATION', trigger: { from: 1, bracketed: false, grouped: false },
      }));
    };
    // The global key handler dispatches on Escape while the picker is open.
    open();
    const dispatch = vi.spyOn(view, 'dispatch');
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    expect(dispatch).toHaveBeenCalledTimes(1);

    open();
    dispatch.mockClear();
    stub.status = EditorStatus.OnDestroy;
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));

    expect(view.isDestroyed).toBe(false);
    expect(dispatch).not.toHaveBeenCalled();
    view.destroy();
    await nextMacrotask();
  });
});

describe('citation plugin async dispatch guard', () => {
  it('dispatches no reference load that resolves after the editor starts tearing down', async () => {
    let resolveRead: (value: string | null) => void = () => undefined;
    const readFile = vi.fn(() => new Promise<string | null>((resolve) => { resolveRead = resolve; }));
    const view = mount({ ...workspace(), readFile });
    const stub = { status: EditorStatus.Created };
    trackEditorView(view, stub);
    const dispatch = vi.spyOn(view, 'dispatch');

    stub.status = EditorStatus.OnDestroy;
    resolveRead(null);
    await nextMacrotask();

    expect(view.isDestroyed).toBe(false);
    expect(dispatch).not.toHaveBeenCalled();
    view.destroy();
    await nextMacrotask();
  });

  it('dispatches no decoration rebuild whose timer fires after teardown begins', async () => {
    const view = mount();
    const stub = { status: EditorStatus.Created };
    trackEditorView(view, stub);
    await flushMicrotasks();
    const dispatch = vi.spyOn(view, 'dispatch');

    stub.status = EditorStatus.OnDestroy;
    await nextMacrotask();

    expect(view.isDestroyed).toBe(false);
    expect(dispatch).not.toHaveBeenCalled();
    view.destroy();
    await nextMacrotask();
  });
});
