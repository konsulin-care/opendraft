// @vitest-environment jsdom
/**
 * BlockBody review tests: a thread anchored in the block file renders its
 * quoted text with the `od-thread` decoration class, and triggering the
 * comment command on a selection publishes a pending comment to the review
 * sidebar store instead of rendering a composer under the block.
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { act, render, screen, waitFor } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { editorViewCtx } from '@milkdown/kit/core';
import { TextSelection } from '@milkdown/kit/prose/state';
import type { EditorView } from '@milkdown/kit/prose/view';
import { MemoryWorkspace } from '@opendraft/workspace';
import { captureAnchor, serializeSession, toCodePoints } from '@opendraft/review';

import { getActiveBlockEditor } from '../caret-mode-switch';
import { triggerComment } from '../review/comment-command';
import { createMemoryDraftStorage, reviewDraftStorageKey } from '../review/draft-store';
import { setEditorMode } from '../review/editor-mode';
import { ReviewProvider } from '../review/review-context';
import {
  clearPendingComment,
  open,
  pendingComment,
  resetReviewSidebar,
} from '../review/review-sidebar-store';
import { BlockBody } from './BlockBody';
import { DIR, installBlockBodyHarness, uninstallBlockBodyHarness } from './block-body-harness';

/** Block file of the fixture body. */
const FILE = 'methods.qmd';

/** Raw block file text the fixture seeds. */
const RAW = '# Methods {#sec-methods .deo-section}\nBody text.\n';

/** Fixed base commit SHA of the fixture session. */
const BASE = 'a'.repeat(40);

/** Offsets of the quoted word inside the raw file. */
const QUOTE = 'Body';
const QUOTE_START = toCodePoints(RAW.slice(0, RAW.indexOf(QUOTE))).length;

/** Session file holding one thread anchored on the quoted word. */
const SESSION = serializeSession({
  schema: 'opendraft/review@1', base: BASE,
  items: [{ id: 'sari-7k2f', file: `blocks/${FILE}`, ...captureAnchor(RAW, QUOTE_START, QUOTE_START + QUOTE.length), comment: 'Consider tightening this sentence.', at: '2026-11-27T10:00:00Z' }],
});

/** Session file holding one open suggestion anchored on the quoted word. */
const SUGGESTION_SESSION = serializeSession({
  schema: 'opendraft/review@1', base: BASE,
  items: [{ id: 'sari-9p4d', file: `blocks/${FILE}`, ...captureAnchor(RAW, QUOTE_START, QUOTE_START + QUOTE.length), replace: 'Revised wording', at: '2026-11-27T10:00:00Z' }],
});

/** Code-point offset of the word "text" in the raw block file. */
const WORD_START = toCodePoints(RAW.slice(0, RAW.indexOf('text'))).length;

/** Draft storage holding a newer own suggestion, so sari's one is not own. */
async function budiDraftStorage() {
  const storage = createMemoryDraftStorage();
  const item = { id: 'budi-own002', file: `blocks/${FILE}`, ...captureAnchor(RAW, WORD_START, WORD_START + 4), replace: 'Revised text', at: '2026-11-27T11:00:00Z' };
  await storage.set(reviewDraftStorageKey(DIR, DIR), JSON.stringify({ version: 1, items: [item], replies: [], decisions: [] }));
  return storage;
}

beforeEach(() => {
  resetReviewSidebar();
  installBlockBodyHarness();
});

afterEach(() => {
  setEditorMode('editing');
  resetReviewSidebar();
  uninstallBlockBodyHarness();
});

/** Render a block body inside a review provider seeded with the session. */
async function mountReviewBody(withSession: boolean, session = SESSION, storage = createMemoryDraftStorage()) {
  const ws = new MemoryWorkspace();
  await ws.writeFile(`${DIR}/blocks/${FILE}`, RAW);
  if (withSession) {
    await ws.writeFile(`${DIR}/_review/20261127-100000-sari.yml`, session);
  }
  const body = <BlockBody ws={ws} dir={DIR} short="methods" file={FILE} title="Methods" collapsed={false} />;
  return render(
    <ReviewProvider workspace={ws} manuscriptDir={DIR} login="budi" canPush={false} storage={storage} base={BASE}>
      {body}
    </ReviewProvider>,
  );
}

/** Resolve once the block editor surface exists and is registered. */
async function waitForSurface(): Promise<HTMLElement> {
  let surface: HTMLElement | null = null;
  await waitFor(() => {
    surface = document.querySelector<HTMLElement>(
      '[data-testid="block-body-editor"] .ProseMirror',
    );
    expect(surface).not.toBeNull();
    expect(getActiveBlockEditor()).toBeDefined();
  }, { timeout: 10000 });
  return surface as unknown as HTMLElement;
}

/** Select the quoted word inside the mounted block editor. */
function selectQuote(quote: string): void {
  const editor = getActiveBlockEditor();
  if (editor === undefined) throw new Error('no block editor registered');
  editor.action((ctx) => {
    const view = ctx.get(editorViewCtx);
    let from = -1;
    view.state.doc.descendants((node, pos) => {
      const text = node.text ?? '';
      const index = text.indexOf(quote);
      if (node.isText && index >= 0 && from < 0) from = pos + index;
      return true;
    });
    if (from < 0) throw new Error(`quote not found in editor: ${quote}`);
    const to = from + quote.length;
    view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, from, to)));
  });
}

/** Type one character at the end of the fixture paragraph. */
function typeAtEnd(char: string): void {
  const editor = getActiveBlockEditor();
  if (editor === undefined) throw new Error('no block editor registered');
  editor.action((ctx) => {
    const view: EditorView = ctx.get(editorViewCtx);
    let at = -1;
    view.state.doc.descendants((node, pos) => {
      const text = node.text ?? '';
      const index = text.indexOf('Body text.');
      if (node.isText && index >= 0 && at < 0) at = pos + index + 'Body text.'.length;
      return true;
    });
    if (at < 0) throw new Error('fixture text not found');
    view.someProp('handleTextInput', (handler) =>
      handler(view, at, at, char, () => view.state.tr));
  });
}

/** Insert one character at the start of the fixture paragraph. */
function typeBeforeQuote(char: string): void {
  const editor = getActiveBlockEditor();
  if (editor === undefined) throw new Error('no block editor registered');
  editor.action((ctx) => {
    const view: EditorView = ctx.get(editorViewCtx);
    let at = -1;
    view.state.doc.descendants((node, pos) => {
      const index = (node.text ?? '').indexOf(QUOTE);
      if (node.isText && index >= 0 && at < 0) at = pos + index;
      return true;
    });
    if (at < 0) throw new Error(`quote not found in editor: ${QUOTE}`);
    view.someProp('handleTextInput', (handler) =>
      handler(view, at, at, char, () => view.state.tr));
  });
}

describe('BlockBody review decorations', () => {
  it('renders an anchored thread text with class od-thread', async () => {
    await mountReviewBody(true);
    await waitForSurface();
    await waitFor(() => {
      const marks = document.querySelectorAll(
        '[data-testid="block-body-editor"] .ProseMirror .od-thread',
      );
      expect(marks.length).toBe(1);
      expect(marks[0]).toHaveTextContent(QUOTE);
    }, { timeout: 10000 });
  }, 20000);
});

describe('BlockBody review decorations while Suggesting', () => {
  it('keeps an anchored mark on its text when a suggestion precedes it', async () => {
    const THREAD = '[data-testid="block-body-editor"] .ProseMirror .od-thread';
    await mountReviewBody(true);
    await waitForSurface();
    await act(async () => setEditorMode('suggesting'));
    await waitFor(() => expect(document.querySelector(THREAD)).not.toBeNull(), { timeout: 10000 });

    await act(async () => typeBeforeQuote('o'));

    const marks = document.querySelectorAll(THREAD);
    expect(marks).toHaveLength(1);
    expect(marks[0]?.textContent).toBe(QUOTE);
    expect(document.querySelectorAll(`${THREAD}-caret`)).toHaveLength(0);
  }, 20000);
});

describe('BlockBody suggestion decorations', () => {
  it('renders an anchored suggestion without thread marks or carets', async () => {
    await mountReviewBody(true, SUGGESTION_SESSION, await budiDraftStorage());
    await waitForSurface();
    const editor = '[data-testid="block-body-editor"] .ProseMirror';
    await waitFor(() => {
      expect(document.querySelector(`${editor} .od-suggest-strike`)).toHaveTextContent(QUOTE);
    }, { timeout: 10000 });
    expect(document.querySelectorAll(`${editor} .od-thread`)).toHaveLength(0);
    expect(document.querySelectorAll(`${editor} .od-thread-caret`)).toHaveLength(0);
  }, 20000);
});

describe('BlockBody review suggestion decorations', () => {
  it('renders typed Suggesting-mode text in an od-suggest-ins highlight', async () => {
    await mountReviewBody(false);
    await waitForSurface();
    await act(async () => setEditorMode('suggesting'));

    await act(async () => typeAtEnd('X'));

    await waitFor(() => {
      const highlight = document.querySelector(
        '[data-testid="block-body-editor"] .ProseMirror .od-suggest-ins',
      );
      expect(highlight).not.toBeNull();
      expect(highlight).toHaveTextContent('X');
    }, { timeout: 10000 });

    const editor = getActiveBlockEditor();
    if (editor === undefined) throw new Error('no block editor registered');
    editor.action((ctx) => {
      expect(ctx.get(editorViewCtx).state.doc.textContent).toContain('X');
    });
  }, 20000);
});

/** Collapse the editor selection to a caret so the range cannot be anchored. */
function collapseSelection(): void {
  const editor = getActiveBlockEditor();
  if (editor === undefined) throw new Error('no block editor registered');
  editor.action((ctx) => {
    const view = ctx.get(editorViewCtx);
    view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, 1)));
  });
}

/** Trigger the comment command on the registered block editor. */
function commentOnSelection(): void {
  const editor = getActiveBlockEditor();
  if (editor === undefined) throw new Error('no block editor registered');
  triggerComment(editor.action((ctx) => ctx.get(editorViewCtx)));
}

describe('BlockBody review comment action', () => {
  it('publishes the selected quote as a pending comment and renders no composer', async () => {
    await mountReviewBody(false);
    await waitForSurface();
    selectQuote(QUOTE);
    expect(screen.queryByTestId('review-comment-action')).toBeNull();
    commentOnSelection();
    await waitFor(() => {
      expect(pendingComment()).not.toBeNull();
    });
    const pending = pendingComment();
    expect(pending?.file).toBe(`blocks/${FILE}`);
    expect(pending?.anchor?.exact).toBe(QUOTE);
    expect(pending?.fallback).toBe(false);
    expect(open()).toBe(true);
    expect(screen.queryByTestId('review-composer')).toBeNull();
  }, 20000);

  it('highlights the pending range and clears it with the pending comment', async () => {
    await mountReviewBody(false);
    await waitForSurface();
    selectQuote(QUOTE);
    commentOnSelection();

    const PENDING_MARK = '[data-testid="block-body-editor"] .ProseMirror .od-pending-comment';
    await waitFor(() => {
      expect(document.querySelector(PENDING_MARK)).toHaveTextContent(QUOTE);
    }, { timeout: 10000 });

    await act(async () => clearPendingComment());

    await waitFor(() => {
      expect(document.querySelector(PENDING_MARK)).toBeNull();
    }, { timeout: 10000 });
  }, 20000);
});

describe('BlockBody review fallback comment', () => {
  it('publishes a block-level fallback when the selection cannot be anchored', async () => {
    await mountReviewBody(false);
    await waitForSurface();
    collapseSelection();
    commentOnSelection();
    await waitFor(() => {
      expect(pendingComment()).not.toBeNull();
    });
    const pending = pendingComment();
    expect(pending?.file).toBe(`blocks/${FILE}`);
    expect(pending?.anchor).toBeNull();
    expect(pending?.fallback).toBe(true);
    expect(open()).toBe(true);
    expect(screen.queryByTestId('review-composer')).toBeNull();
  }, 20000);
});
