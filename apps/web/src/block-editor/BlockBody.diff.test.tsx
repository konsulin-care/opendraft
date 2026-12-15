// @vitest-environment jsdom
/**
 * BlockBody diff tests: when the editor-mode store publishes a base text
 * for the block file, the body seeds its editor with that base and starts
 * the read-only diff view against the current file text.
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { act, render, waitFor } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { MemoryWorkspace } from '@opendraft/workspace';

import { DIFF_ADDED_CLASS, DIFF_READONLY_CLASS, DIFF_REMOVED_CLASS } from '../review/diff-view';
import { clearDiffBase, setDiffBase, setEditorMode } from '../review/editor-mode';
import { BlockBody } from './BlockBody';
import { DIR, installBlockBodyHarness, uninstallBlockBodyHarness } from './block-body-harness';

/** Block file of the fixture body. */
const FILE = 'methods.qmd';

/** File reference relative to the manuscript directory. */
const REVIEW_FILE = `blocks/${FILE}`;

/** Full repo path used as the diff base key. */
const BASE_KEY = `${DIR}/${REVIEW_FILE}`;

/** Current file text seeded in the workspace. */
const HEAD = '# Methods {#sec-methods .deo-section}\nRevised wording.\n';

/** Base text the diff view renders against. */
const BASE = '# Methods {#sec-methods .deo-section}\nOriginal wording.\n';

beforeEach(() => {
  installBlockBodyHarness();
  setEditorMode('editing');
  clearDiffBase();
});

afterEach(() => {
  clearDiffBase();
  uninstallBlockBodyHarness();
});

/**
 * Render a block body over the current file text.
 *
 * @returns The workspace seeded with the block file.
 */
async function mountDiffBody(): Promise<MemoryWorkspace> {
  const ws = new MemoryWorkspace();
  await ws.writeFile(`${DIR}/${REVIEW_FILE}`, HEAD);
  render(
    <BlockBody ws={ws} dir={DIR} short="methods" file={FILE} title="Methods" collapsed={false} />,
  );
  return ws;
}

/**
 * Read the text of every element carrying a class.
 *
 * @param root - Root to search.
 * @param className - Class to match.
 * @returns The text content of each match.
 */
function textsOf(root: HTMLElement, className: string): string[] {
  return [...root.querySelectorAll(`.${className}`)].map((el) => el.textContent ?? '');
}

/** Mount the body and wait until its editor root exists. */
async function mountReady(): Promise<void> {
  await mountDiffBody();
  await waitFor(() => {
    expect(document.querySelector('[data-testid="block-body-editor"]')).not.toBeNull();
  }, { timeout: 10000 });
}

describe('BlockBody diff view', () => {
  it('renders the diff view against the base text of its file', async () => {
    await mountDiffBody();

    await waitFor(() => {
      expect(document.querySelector('[data-testid="block-body-editor"]')).not.toBeNull();
    }, { timeout: 10000 });

    act(() => {
      setDiffBase(new Map([[BASE_KEY, BASE]]));
    });

    await waitFor(() => {
      const root = document.querySelector<HTMLElement>('[data-testid="block-body-editor"]');
      expect(root).not.toBeNull();
      const element = root as HTMLElement;
      expect(element.classList.contains(DIFF_READONLY_CLASS)).toBe(true);
      expect(textsOf(element, DIFF_REMOVED_CLASS).join(' ')).toContain('Original');
      expect(textsOf(element, DIFF_ADDED_CLASS).join(' ')).toContain('Revised');
    }, { timeout: 10000 });
  }, 20000);

  it('uses its own manuscript entry, not another with the same file name', async () => {
    await mountReady();
    act(() => {
      setDiffBase(new Map([
        [`manuscripts/other/${REVIEW_FILE}`, '# Methods {#sec-methods .deo-section}\nForeign text.\n'],
        [BASE_KEY, BASE],
      ]));
    });
    await waitFor(() => {
      const root = document.querySelector<HTMLElement>('[data-testid="block-body-editor"]') as HTMLElement;
      expect(textsOf(root, DIFF_REMOVED_CLASS).join(' ')).toContain('Original');
      expect(root.textContent ?? '').not.toContain('Foreign');
    }, { timeout: 10000 });
  }, 20000);

  it('renders the whole block as added when the base lacks its path', async () => {
    await mountReady();
    act(() => {
      setDiffBase(new Map([[`manuscripts/other/${REVIEW_FILE}`, BASE]]));
    });
    await waitFor(() => {
      const root = document.querySelector<HTMLElement>('[data-testid="block-body-editor"]') as HTMLElement;
      expect(root.classList.contains(DIFF_READONLY_CLASS)).toBe(true);
      expect(textsOf(root, DIFF_ADDED_CLASS).join(' ')).toContain('Revised wording.');
      expect(textsOf(root, DIFF_REMOVED_CLASS).join(' ')).not.toContain('Original');
    }, { timeout: 10000 });
  }, 20000);
});
