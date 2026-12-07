// @vitest-environment jsdom
/**
 * BlockBody Suggesting-mode tests: typed text paints in the editor inside an
 * `od-suggest-ins` highlight before any timer runs, flushes into one open draft
 * suggestion after the idle delay without writing the block file, and Mod+Alt+S
 * flips the shared mode.
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { act, render, waitFor } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { editorViewCtx } from '@milkdown/kit/core';
import type { EditorView } from '@milkdown/kit/prose/view';
import { MemoryWorkspace } from '@opendraft/workspace';
import { captureAnchor, toCodePoints } from '@opendraft/review';
import type { Thread } from '@opendraft/review';

import { getActiveBlockEditor } from '../caret-mode-switch';
import { createMemoryDraftStorage, reviewDraftStorageKey } from '../review/draft-store';
import { setEditorMode, useEditorMode } from '../review/editor-mode';
import { ReviewProvider, useReviewContext } from '../review/review-context';
import { BlockBody } from './BlockBody';
import { ReadOnlyContext } from './read-only-context';
import {
  DIR,
  SAVE_WINDOW_MS,
  installBlockBodyHarness,
  uninstallBlockBodyHarness,
} from './block-body-harness';

/** Block file of the fixture body. */
const FILE = 'methods.qmd';

/** Raw block file text the fixture seeds. */
const RAW = '# Methods {#sec-methods .deo-section}\nBody text.\n';

/** Fixed base commit SHA of the fixture session. */
const BASE = 'a'.repeat(40);

/** Replacement text of the seeded own suggestion. */
const OWN_REPLACE = 'Rewritten prose';

/** Start offset of the quoted word in the raw file. */
const OWN_START = toCodePoints(RAW.slice(0, RAW.indexOf('Body'))).length;

/** Own open draft suggestion seeded into the provider's draft storage. */
const OWN_ITEM = {
  id: 'budi-own001',
  file: `blocks/${FILE}`,
  ...captureAnchor(RAW, OWN_START, OWN_START + 'Body'.length),
  replace: OWN_REPLACE,
  at: '2026-11-27T10:00:00Z',
};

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
 * @param readOnly - Whether to wrap the body in a true read-only provider.
 * @returns The workspace seeded with the block file and its path.
 */
async function mountSuggestBody(
  readOnly = false,
  seedOwn = false,
): Promise<{ ws: MemoryWorkspace; path: string }> {
  const ws = new MemoryWorkspace();
  const path = `${DIR}/blocks/${FILE}`;
  await ws.writeFile(path, RAW);
  const storage = createMemoryDraftStorage();
  if (seedOwn) {
    await storage.set(reviewDraftStorageKey(DIR, DIR), JSON.stringify({
      version: 1, items: [OWN_ITEM], replies: [], decisions: [],
    }));
  }
  const body = (
    <BlockBody ws={ws} dir={DIR} short="methods" file={FILE} title="Methods" collapsed={false} />
  );
  render(
    <ReviewProvider
      workspace={ws}
      manuscriptDir={DIR}
      login="budi"
      canPush={false}
      storage={storage}
      base={BASE}
    >
      {readOnly ? <ReadOnlyContext.Provider value={true}>{body}</ReadOnlyContext.Provider> : body}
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

/** Type one character at the end of the fixture paragraph. */
function typeChar(view: EditorView, char: string): void {
  const at = view.state.doc.content.size - 1;
  view.someProp('handleTextInput', (handler) => handler(view, at, at, char, () => view.state.tr));
}

/** Type one character at the end of the fixture paragraph. */
function typeAtEnd(char: string): void {
  act(() => {
    withView((view) => typeChar(view, char));
  });
}

/** Call the keydown props of the editor with one keyboard event. */
function pressKey(init: KeyboardEventInit): void {
  act(() => {
    withView((view) => {
      const event = new KeyboardEvent('keydown', init);
      view.someProp('handleKeyDown', (handler) => handler(view, event));
    });
  });
}

/** Draft suggestion threads currently folded into the provider. */
function suggestions(): Thread[] {
  return probeThreads.filter((thread) => thread.kind === 'suggestion');
}

/** The mounted ProseMirror surface of the block editor. */
function surface(): HTMLElement {
  const element = document.querySelector<HTMLElement>(
    '[data-testid="block-body-editor"] .ProseMirror',
  );
  if (element === null) throw new Error('no editor surface mounted');
  return element;
}

/** Text currently painted inside `od-suggest-ins` highlights. */
function insertedHighlightText(): string {
  return [...document.querySelectorAll(
    '[data-testid="block-body-editor"] .ProseMirror .od-suggest-ins',
  )].map((node) => node.textContent ?? '').join('');
}

/** Plain text of the live ProseMirror document. */
function docText(): string {
  let text = '';
  withView((view) => {
    text = view.state.doc.textContent;
  });
  return text;
}

describe('BlockBody Suggesting mode', () => {
  it('paints typed text immediately and flushes it as one suggestion', async () => {
    const { ws, path } = await mountSuggestBody();
    await act(async () => setEditorMode('suggesting'));
    await waitFor(() => expect(probeMode).toBe('suggesting'));

    for (const char of [...'This is']) typeAtEnd(char);

    expect(insertedHighlightText()).toBe('This is');
    expect(docText()).toContain('This is');

    await waitFor(() => {
      expect(suggestions()).toHaveLength(1);
      expect(suggestions()[0]).toMatchObject({ kind: 'suggestion', replace: 'This is' });
    });
    expect(await ws.readFile(path)).toBe(RAW);
  }, 20000);

  it('keeps the block file unchanged past the autosave window', async () => {
    const { ws, path } = await mountSuggestBody();
    await act(async () => setEditorMode('suggesting'));
    await waitFor(() => expect(probeMode).toBe('suggesting'));

    typeAtEnd('Z');
    await waitFor(() => expect(suggestions()).toHaveLength(1));
    await act(() => new Promise<void>((resolve) => setTimeout(resolve, SAVE_WINDOW_MS)));

    expect(await ws.readFile(path)).toBe(RAW);
  }, 20000);

  it('re-applies an own open suggestion when mounting in Suggesting', async () => {
    setEditorMode('suggesting');
    await mountSuggestBody(false, true);

    await waitFor(() => {
      expect(insertedHighlightText().length).toBeGreaterThan(0);
      expect(docText()).toContain(OWN_REPLACE);
    });
  }, 20000);
});

describe('BlockBody Suggesting lifecycle', () => {
  it('restores the file text and overlays own suggestions when leaving Suggesting', async () => {
    setEditorMode('suggesting');
    await mountSuggestBody(false, true);
    await waitFor(() => expect(insertedHighlightText().length).toBeGreaterThan(0));

    await act(async () => setEditorMode('editing'));
    await waitFor(() => expect(probeMode).toBe('editing'));
    await waitFor(() => {
      expect(docText()).not.toContain(OWN_REPLACE);
      expect(suggestions()).toHaveLength(1);
      expect(document.querySelector('.ProseMirror .od-suggest-del')).not.toBeNull();
      expect(insertedHighlightText()).toBe(OWN_REPLACE);
    });
  }, 20000);

  it('undoes typed text with Mod+Z and removes the draft item on the next flush', async () => {
    await mountSuggestBody();
    await act(async () => setEditorMode('suggesting'));
    await waitFor(() => expect(probeMode).toBe('suggesting'));

    typeAtEnd('X');
    expect(docText()).toContain('X');
    await waitFor(() => expect(suggestions()).toHaveLength(1));

    pressKey({ key: 'z', code: 'KeyZ', ctrlKey: true });
    await waitFor(() => expect(docText()).not.toContain('X'));
    await waitFor(() => expect(suggestions()).toHaveLength(0));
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

describe('BlockBody read-only Suggesting mode', () => {
  it('accepts typed suggestions in a read-only block while Suggesting', async () => {
    const { ws, path } = await mountSuggestBody(true);
    expect(surface()).toHaveAttribute('contenteditable', 'false');

    await act(async () => setEditorMode('suggesting'));
    await waitFor(() => expect(probeMode).toBe('suggesting'));
    await waitFor(() => expect(surface()).toHaveAttribute('contenteditable', 'true'));

    typeAtEnd('X');

    expect(insertedHighlightText()).toBe('X');
    await waitFor(() => {
      expect(suggestions()).toHaveLength(1);
      expect(suggestions()[0]).toMatchObject({ kind: 'suggestion', replace: 'X' });
    });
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
