// @vitest-environment jsdom
/** BlockBody suggestion-mode tests: typed text becomes one draft suggestion without writing the file. */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { act, render, waitFor } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { editorViewCtx } from '@milkdown/kit/core';
import { TextSelection } from '@milkdown/kit/prose/state';
import type { EditorView } from '@milkdown/kit/prose/view';
import { MemoryWorkspace } from '@opendraft/workspace';
import { captureAnchor, toCodePoints } from '@opendraft/review';
import type { Thread } from '@opendraft/review';
import { getActiveBlockEditor } from '../caret-mode-switch';
import { createMemoryDraftStorage, reviewDraftStorageKey } from '../review/draft-store';
import { setEditorMode, useEditorMode, type EditorMode } from '../review/editor-mode';
import { ReviewProvider, useReviewContext } from '../review/review-context';
import type { UseReviewResult } from '../review/use-review';
import { BlockBody } from './BlockBody';
import { ReadOnlyContext } from './read-only-context';
import { DIR, SAVE_WINDOW_MS, installBlockBodyHarness, uninstallBlockBodyHarness } from './block-body-harness';
const FILE = 'methods.qmd';
const RAW = '# Methods {#sec-methods .deo-section}\nBody text.\n';
const BASE = 'a'.repeat(40);
const OWN_REPLACE = 'Rewritten prose';
const OWN_START = toCodePoints(RAW.slice(0, RAW.indexOf('Body'))).length;
const TRAIL_START = toCodePoints(RAW.slice(0, RAW.indexOf('text'))).length;
/** Own open draft suggestion seeded into the provider's draft storage. */
const OWN_ITEM = {
  id: 'budi-own001', file: `blocks/${FILE}`,
  ...captureAnchor(RAW, OWN_START, OWN_START + 'Body'.length),
  replace: OWN_REPLACE, at: '2026-11-27T10:00:00Z',
};
/** Second own suggestion: the trailing word replaced by `prose`. */
const TRAIL_ITEM = {
  ...OWN_ITEM, id: 'budi-own002',
  ...captureAnchor(RAW, TRAIL_START, TRAIL_START + 'text'.length),
  replace: 'prose', at: '2026-11-27T10:01:00Z',
};
let probeThreads: readonly Thread[] = [];
let probeReview: UseReviewResult | null = null;
let probeMode = '';
let probeLoading = true;
/** Render-nothing probe that mirrors the provider and mode state. */
function Probe() {
  const review = useReviewContext();
  const { mode } = useEditorMode();
  probeThreads = review.threads; probeReview = review; probeMode = mode; probeLoading = review.loading;
  return null;
}
beforeEach(() => {
  installBlockBodyHarness();
  probeThreads = []; probeReview = null; probeMode = ''; probeLoading = true;
  setEditorMode('editing');
});
afterEach(uninstallBlockBodyHarness);
/** Render a block body inside a review provider, optionally seeding draft items. */
async function mountSuggestBody(readOnly = false, seedOwn: readonly unknown[] = []) {
  const ws = new MemoryWorkspace();
  const path = `${DIR}/blocks/${FILE}`;
  await ws.writeFile(path, RAW);
  const storage = createMemoryDraftStorage();
  const seed = JSON.stringify({ version: 1, items: seedOwn, replies: [], decisions: [] });
  if (seedOwn.length > 0) await storage.set(reviewDraftStorageKey(DIR, DIR), seed);
  const body = <BlockBody ws={ws} dir={DIR} short="methods" file={FILE} title="Methods" collapsed={false} />;
  render(
    <ReviewProvider workspace={ws} manuscriptDir={DIR} login="budi" canPush={false} storage={storage} base={BASE}>
      {readOnly ? <ReadOnlyContext.Provider value={true}>{body}</ReadOnlyContext.Provider> : body}
      <Probe />
    </ReviewProvider>,
  );
  await waitFor(() => { expect(probeLoading).toBe(false); expect(getActiveBlockEditor()).toBeDefined(); }, { timeout: 10000 });
  return { ws, path };
}
/** Mount the body in the given suggestion-tracking mode. */
async function startMode(mode: EditorMode = 'suggesting', seedOwn: readonly unknown[] = []) {
  const mounted = await mountSuggestBody(false, seedOwn);
  await act(async () => setEditorMode(mode));
  await waitFor(() => expect(probeMode).toBe(mode));
  return mounted;
}
/** Reject one of the seeded own suggestions through the shared review state. */
async function reject(id: string): Promise<void> { await act(async () => { await probeReview?.stageDecision(id, 'rejected'); }); }
/** Advance real time past the listener debounce and autosave window. */
async function waitSaveWindow(): Promise<void> {
  await act(() => new Promise<void>((resolve) => setTimeout(resolve, SAVE_WINDOW_MS)));
}
function withView(run: (view: EditorView) => void): void {
  const editor = getActiveBlockEditor();
  if (editor === undefined) throw new Error('no block editor registered');
  editor.action((ctx) => run(ctx.get(editorViewCtx)));
}
function applyTextInput(view: EditorView, from: number, to: number, char: string): void {
  view.someProp('handleTextInput', (handler) => handler(view, from, to, char, () => view.state.tr));
}
function typeChar(view: EditorView, char: string): void {
  const at = view.state.doc.content.size - 1;
  applyTextInput(view, at, at, char);
}
function typeAtEnd(char: string): void {
  act(() => { withView((view) => typeChar(view, char)); });
}
function insertAtEnd(text: string): void {
  act(() => withView((view) => {
    const at = view.state.doc.content.size - 1;
    view.dispatch(view.state.tr.insertText(text, at));
  }));
}
/** Replace the current selection by typing one character through the input handlers. */
function typeReplacingSelection(char: string): void {
  act(() => withView((view) => {
    const { from, to } = view.state.selection;
    applyTextInput(view, from, to, char);
  }));
}
/** Select one word of the mounted block document. */
function selectText(word: string): void {
  act(() => withView((view) => {
    let from = -1;
    view.state.doc.descendants((node, pos) => {
      const index = node.isText ? (node.text ?? '').indexOf(word) : -1;
      if (index >= 0 && from < 0) from = pos + index;
      return from < 0;
    });
    if (from < 0) throw new Error(`word not found in editor: ${word}`);
    view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, from, from + word.length)));
  }));
}
/** Call the keydown props of the editor with one keyboard event. */
function pressKey(init: KeyboardEventInit): void {
  act(() => withView((view) => {
    const event = new KeyboardEvent('keydown', init);
    view.someProp('handleKeyDown', (handler) => handler(view, event));
  }));
}
function suggestions(): Thread[] { return probeThreads.filter((thread) => thread.kind === 'suggestion'); }
function surface(): HTMLElement {
  const element = document.querySelector<HTMLElement>('[data-testid="block-body-editor"] .ProseMirror');
  if (element === null) throw new Error('no editor surface mounted');
  return element;
}
const HIGHLIGHT = '[data-testid="block-body-editor"] .ProseMirror .od-suggest-ins';
function insertedHighlightText(): string {
  return [...document.querySelectorAll(HIGHLIGHT)].map((node) => node.textContent ?? '').join('');
}
function docText(): string {
  let text = '';
  withView((view) => { text = view.state.doc.textContent; }); return text;
}
describe('BlockBody Suggesting mode', () => {
  it('paints typed text immediately and flushes it as one suggestion', async () => {
    const { ws, path } = await startMode();
    for (const char of [...'This is']) typeAtEnd(char);
    expect(insertedHighlightText()).toBe('This is');
    expect(docText()).toContain('This is');
    await waitFor(() => expect(suggestions()[0]).toMatchObject({ kind: 'suggestion', replace: 'This is' }));
    expect(suggestions()).toHaveLength(1);
    expect(await ws.readFile(path)).toBe(RAW);
  }, 20000);
  it('tracks typed text as one suggestion while transcribing', async () => {
    const { ws, path } = await startMode('transcribing');
    for (const char of [...'From Prof']) typeAtEnd(char);
    await waitFor(() => expect(suggestions()[0]).toMatchObject({ kind: 'suggestion', replace: 'From Prof' }));
    expect(suggestions()).toHaveLength(1);
    expect(await ws.readFile(path)).toBe(RAW);
  }, 20000);
  it('keeps the block file unchanged past the autosave window', async () => {
    const { ws, path } = await startMode();
    typeAtEnd('Z');
    await waitFor(() => expect(suggestions()).toHaveLength(1));
    await waitSaveWindow();
    expect(await ws.readFile(path)).toBe(RAW);
  }, 20000);
  it('re-applies an own open suggestion when mounting in Suggesting', async () => {
    setEditorMode('suggesting');
    await mountSuggestBody(false, [OWN_ITEM]);
    await waitFor(() => expect(docText()).toContain(OWN_REPLACE));
    expect(insertedHighlightText().length).toBeGreaterThan(0);
  }, 20000);
});
describe('BlockBody Suggesting rejection', () => {
  it('removes a rejected own suggestion from the surface', async () => {
    setEditorMode('suggesting');
    await mountSuggestBody(false, [OWN_ITEM]);
    await waitFor(() => expect(docText()).toContain(OWN_REPLACE));
    await reject(OWN_ITEM.id);
    await waitFor(() => expect(docText()).not.toContain(OWN_REPLACE));
    expect(docText()).toContain('Body text.');
  }, 20000);
  it('keeps a still-open own suggestion applied after rejecting another', async () => {
    setEditorMode('suggesting');
    await mountSuggestBody(false, [OWN_ITEM, TRAIL_ITEM]);
    await waitFor(() => { expect(docText()).toContain(OWN_REPLACE); expect(docText()).toContain('prose'); });
    await reject(OWN_ITEM.id);
    await waitFor(() => expect(docText()).not.toContain(OWN_REPLACE));
    expect(docText()).toContain('prose');
  }, 20000);
});
describe('BlockBody Suggesting lifecycle', () => {
  it('restores the file text and overlays own suggestions when leaving Suggesting', async () => {
    setEditorMode('suggesting');
    await mountSuggestBody(false, [OWN_ITEM]);
    await waitFor(() => expect(insertedHighlightText().length).toBeGreaterThan(0));
    await act(async () => setEditorMode('editing'));
    await waitFor(() => expect(probeMode).toBe('editing'));
    await waitFor(() => expect(insertedHighlightText()).toBe(OWN_REPLACE));
    expect(docText()).not.toContain(OWN_REPLACE);
    expect(suggestions()).toHaveLength(1);
    expect(document.querySelector('.ProseMirror .od-suggest-del')).not.toBeNull();
  }, 20000);
  it('undoes typed text with Mod+Z and removes the draft item on the next flush', async () => {
    await startMode();
    typeAtEnd('X');
    expect(docText()).toContain('X');
    await waitFor(() => expect(suggestions()).toHaveLength(1));
    pressKey({ key: 'z', code: 'KeyZ', ctrlKey: true });
    await waitFor(() => expect(docText()).not.toContain('X'));
    await waitFor(() => expect(suggestions()).toHaveLength(0));
  }, 20000);
});
describe('BlockBody Suggesting deletion keys', () => {
  it('removes a selected word with Backspace as one deletion suggestion', async () => {
    const { ws, path } = await startMode();
    selectText('Body');
    pressKey({ key: 'Backspace', code: 'Backspace' });
    await waitFor(() => expect(suggestions()[0]).toMatchObject({ kind: 'suggestion', exact: 'Body', replace: '' }));
    expect(docText()).not.toContain('Body');
    expect(suggestions()).toHaveLength(1);
    expect(await ws.readFile(path)).toBe(RAW);
  }, 20000);
  it('removes a selected word with Delete as one deletion suggestion', async () => {
    const { ws, path } = await startMode();
    selectText('text');
    pressKey({ key: 'Delete', code: 'Delete' });
    await waitFor(() => expect(suggestions()[0]).toMatchObject({ kind: 'suggestion', exact: 'text', replace: '' }));
    expect(docText()).not.toContain('text');
    expect(suggestions()).toHaveLength(1);
    expect(await ws.readFile(path)).toBe(RAW);
  }, 20000);
});
describe('BlockBody Suggesting keystroke', () => {
  it('toggles the shared mode with Mod+Alt+S from inside the editor', async () => {
    await mountSuggestBody();
    await waitFor(() => expect(probeMode).toBe('editing'));
    pressKey({ key: 's', code: 'KeyS', metaKey: true, altKey: true });
    await waitFor(() => expect(probeMode).toBe('suggesting'));
    pressKey({ key: 's', code: 'KeyS', metaKey: true, altKey: true });
    await waitFor(() => expect(probeMode).toBe('editing'));
  }, 20000);
});
describe('BlockBody Suggesting and Editing races', () => {
  it('never writes a selection replaced with a space in Suggesting, even after returning to Editing', async () => {
    const { ws, path } = await startMode();
    selectText('Body');
    typeReplacingSelection(' ');
    act(() => setEditorMode('editing'));
    expect(probeMode).toBe('editing');
    await waitSaveWindow();
    expect(await ws.readFile(path)).toBe(RAW);
  }, 20000);
  it('never writes a Suggesting keystroke still pending when switching to Editing', async () => {
    const { ws, path } = await startMode();
    typeAtEnd('X');
    act(() => setEditorMode('editing'));
    expect(probeMode).toBe('editing');
    await waitSaveWindow();
    expect(await ws.readFile(path)).toBe(RAW);
  }, 20000);
  it('saves an Editing keystroke followed by a switch to Suggesting', async () => {
    const { ws, path } = await startMode('editing');
    insertAtEnd('Q');
    act(() => setEditorMode('suggesting'));
    expect(probeMode).toBe('suggesting');
    await waitSaveWindow();
    expect(await ws.readFile(path)).toContain('Body text.Q');
  }, 20000);
});
describe('BlockBody read-only Suggesting mode', () => {
  it('accepts typed suggestions in a read-only block while Suggesting', async () => {
    const { ws, path } = await mountSuggestBody(true);
    expect(surface()).toHaveAttribute('contenteditable', 'false');
    await act(async () => setEditorMode('suggesting'));
    await waitFor(() => expect(probeMode).toBe('suggesting'));
    await waitFor(() => expect(surface()).toHaveAttribute('contenteditable', 'true'));
    typeAtEnd('X');
    expect(insertedHighlightText()).toBe('X');
    await waitFor(() => expect(suggestions()[0]).toMatchObject({ kind: 'suggestion', replace: 'X' }));
    expect(suggestions()).toHaveLength(1);
    withView((view) => expect(view.state.doc.textContent).toContain('X'));
    expect(await ws.readFile(path)).toBe(RAW);
  }, 20000);
  it('keeps a read-only block non-editable outside Suggesting mode', async () => {
    await mountSuggestBody(true);
    await waitFor(() => expect(probeMode).toBe('editing'));
    expect(surface()).toHaveAttribute('contenteditable', 'false');
    typeAtEnd('X');
    await act(async () => undefined);
    expect(suggestions()).toHaveLength(0);
  }, 20000);
});
