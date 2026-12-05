// @vitest-environment jsdom
/**
 * BlockBody Suggesting-mode tests: typed text becomes a draft suggestion
 * without changing the block file, Mod+Alt+S flips the shared mode, and
 * Mod+Z undoes the last draft suggestion change.
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { act, render, waitFor } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { editorViewCtx } from '@milkdown/kit/core';
import type { EditorView } from '@milkdown/kit/prose/view';
import { MemoryWorkspace } from '@opendraft/workspace';
import type { Thread } from '@opendraft/review';

import { getActiveBlockEditor } from '../caret-mode-switch';
import { createMemoryDraftStorage } from '../review/draft-store';
import { setEditorMode, useEditorMode } from '../review/editor-mode';
import { ReviewProvider, useReviewContext } from '../review/review-context';
import { BlockBody } from './BlockBody';
import { DIR, installBlockBodyHarness, uninstallBlockBodyHarness } from './block-body-harness';

/** Block file of the fixture body. */
const FILE = 'methods.qmd';

/** Raw block file text the fixture seeds. */
const RAW = '# Methods {#sec-methods .deo-section}\nBody text.\n';

/** Fixed base commit SHA of the fixture session. */
const BASE = 'a'.repeat(40);

/** Threads of the last probe render. */
let probeThreads: readonly Thread[] = [];

/** Shared mode of the last probe render. */
let probeMode = '';

/** Loading flag of the last probe render. */
let probeLoading = true;

/** Render-nothing probe that mirrors the provider and mode state. */
function Probe() {
  const review = useReviewContext();
  const { mode } = useEditorMode();
  probeThreads = review.threads;
  probeMode = mode;
  probeLoading = review.loading;
  return null;
}

beforeEach(() => {
  installBlockBodyHarness();
  probeThreads = [];
  probeMode = '';
  probeLoading = true;
  setEditorMode('editing');
});

afterEach(uninstallBlockBodyHarness);

/**
 * Render a block body inside a review provider over the fixture text.
 *
 * @returns The workspace seeded with the block file and its path.
 */
async function mountSuggestBody(): Promise<{ ws: MemoryWorkspace; path: string }> {
  const ws = new MemoryWorkspace();
  const path = `${DIR}/blocks/${FILE}`;
  await ws.writeFile(path, RAW);
  render(
    <ReviewProvider
      workspace={ws}
      manuscriptDir={DIR}
      login="budi"
      canPush={false}
      storage={createMemoryDraftStorage()}
      base={BASE}
    >
      <BlockBody ws={ws} dir={DIR} short="methods" file={FILE} title="Methods" collapsed={false} />
      <Probe />
    </ReviewProvider>,
  );
  await waitFor(() => {
    expect(probeLoading).toBe(false);
    expect(getActiveBlockEditor()).toBeDefined();
  }, { timeout: 10000 });
  return { ws, path };
}

/** Run a callback against the live ProseMirror view of the block editor. */
function withView(run: (view: EditorView) => void): void {
  const editor = getActiveBlockEditor();
  if (editor === undefined) throw new Error('no block editor registered');
  editor.action((ctx) => run(ctx.get(editorViewCtx)));
}

/** Editor position just after the last character of a text run. */
function endOfText(view: EditorView, text: string): number {
  let found = -1;
  view.state.doc.descendants((node, pos) => {
    if (found >= 0 || !node.isText) return true;
    const index = (node.text ?? '').indexOf(text);
    if (index >= 0) found = pos + index + text.length;
    return true;
  });
  if (found < 0) throw new Error(`text not found: ${text}`);
  return found;
}

/** Type one character at the end of the fixture paragraph. */
function typeAt(view: EditorView, char: string): void {
  const at = endOfText(view, 'Body text.');
  view.someProp('handleTextInput', (handler) =>
    handler(view, at, at, char, () => view.state.tr),
  );
}

/** Type one character at the end of the fixture paragraph. */
function typeAtEnd(char: string): void {
  act(() => {
    withView((view) => typeAt(view, char));
  });
}

/** Call the keydown props of the editor with one keyboard event. */
function pressKey(init: KeyboardEventInit): void {
  act(() => {
    withView((view) => {
      const event = init as KeyboardEvent;
      view.someProp('handleKeyDown', (handler) => handler(view, event));
    });
  });
}

/** Draft suggestion threads currently folded into the provider. */
function suggestions(): Thread[] {
  return probeThreads.filter((thread) => thread.kind === 'suggestion');
}

describe('BlockBody Suggesting mode', () => {
  it('adds a draft suggestion and leaves the file text unchanged', async () => {
    const { ws, path } = await mountSuggestBody();
    await act(async () => setEditorMode('suggesting'));
    await waitFor(() => expect(probeMode).toBe('suggesting'));

    typeAtEnd('X');

    await waitFor(() => {
      expect(suggestions()).toHaveLength(1);
      expect(suggestions()[0]).toMatchObject({ kind: 'suggestion', replace: 'X' });
    });
    expect(await ws.readFile(path)).toBe(RAW);
  }, 20000);

  it('toggles the shared mode with Mod+Alt+S from inside the editor', async () => {
    await mountSuggestBody();
    await waitFor(() => expect(probeMode).toBe('editing'));

    pressKey({ key: 's', code: 'KeyS', metaKey: true, altKey: true });
    await waitFor(() => expect(probeMode).toBe('suggesting'));

    pressKey({ key: 's', code: 'KeyS', metaKey: true, altKey: true });
    await waitFor(() => expect(probeMode).toBe('editing'));
  }, 20000);

  it('undoes the last suggestion change with Mod+Z in Suggesting mode', async () => {
    await mountSuggestBody();
    await act(async () => setEditorMode('suggesting'));
    await waitFor(() => expect(probeMode).toBe('suggesting'));

    typeAtEnd('X');
    typeAtEnd('Y');
    await waitFor(() => expect(suggestions()[0]?.replace).toBe('YX'));

    pressKey({ key: 'z', code: 'KeyZ', metaKey: true });
    await waitFor(() => expect(suggestions()[0]?.replace).toBe('X'));
  }, 20000);
});
