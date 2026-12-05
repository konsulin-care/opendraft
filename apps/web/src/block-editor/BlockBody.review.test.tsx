// @vitest-environment jsdom
/**
 * BlockBody review tests: a thread anchored in the block file renders its
 * quoted text with the `od-thread` decoration class, and triggering the
 * comment command on a selection opens the composer prefilled with the
 * selected quote. No standalone Comment button renders under the block.
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { editorViewCtx } from '@milkdown/kit/core';
import { TextSelection } from '@milkdown/kit/prose/state';
import { MemoryWorkspace } from '@opendraft/workspace';
import { captureAnchor, serializeSession, toCodePoints } from '@opendraft/review';

import { getActiveBlockEditor } from '../caret-mode-switch';
import { triggerComment } from '../review/comment-command';
import { createMemoryDraftStorage } from '../review/draft-store';
import { ReviewProvider } from '../review/review-context';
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
  schema: 'opendraft/review@1',
  base: BASE,
  items: [
    {
      id: 'sari-7k2f',
      file: `blocks/${FILE}`,
      ...captureAnchor(RAW, QUOTE_START, QUOTE_START + QUOTE.length),
      comment: 'Consider tightening this sentence.',
      at: '2026-11-27T10:00:00Z',
    },
  ],
});

beforeEach(installBlockBodyHarness);
afterEach(uninstallBlockBodyHarness);

/**
 * Render a block body inside a review provider seeded with the session.
 *
 * @param withSession - Whether to seed the review session file.
 * @returns The rendered container.
 */
async function mountReviewBody(withSession: boolean) {
  const ws = new MemoryWorkspace();
  await ws.writeFile(`${DIR}/blocks/${FILE}`, RAW);
  if (withSession) {
    await ws.writeFile(`${DIR}/_review/20261127-100000-sari.yml`, SESSION);
  }
  return render(
    <ReviewProvider
      workspace={ws}
      manuscriptDir={DIR}
      login="budi"
      canPush={false}
      storage={createMemoryDraftStorage()}
      base={BASE}
    >
      <BlockBody
        ws={ws}
        dir={DIR}
        short="methods"
        file={FILE}
        title="Methods"
        collapsed={false}
      />
    </ReviewProvider>,
  );
}

/**
 * Resolve once the block editor surface exists and is registered.
 *
 * @returns The registered editor surface element.
 */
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

/**
 * Select the quoted word inside the mounted block editor.
 *
 * @param quote - Text to select.
 */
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

describe('BlockBody review comment action', () => {
  it('opens the composer prefilled with the selected quote', async () => {
    await mountReviewBody(false);
    await waitForSurface();
    selectQuote(QUOTE);
    expect(screen.queryByTestId('review-comment-action')).toBeNull();
    const editor = getActiveBlockEditor();
    if (editor === undefined) throw new Error('no block editor registered');
    triggerComment(editor.action((ctx) => ctx.get(editorViewCtx)));
    expect(await screen.findByTestId('review-composer')).toBeInTheDocument();
    expect(screen.getByTestId('composer-quote')).toHaveTextContent(QUOTE);
  }, 20000);
});
