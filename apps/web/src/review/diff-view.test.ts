/**
 * Read-only diff view: plugin registration, insert/delete marks, the
 * read-only root marker and the empty diff for identical input.
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { Crepe } from '@milkdown/crepe';

import {
  DIFF_ADDED_CLASS,
  DIFF_READONLY_CLASS,
  DIFF_REMOVED_CLASS,
  hasDiffMarks,
  registerDiffView,
  startDiffReview,
} from './diff-view';

/** Mounted editor and the container to tear down. */
interface Mounted {
  crepe: Crepe;
  root: HTMLElement;
}

let mounted: Mounted | null = null;

beforeEach(() => {
  mounted = null;
});

afterEach(() => {
  mounted?.crepe.destroy();
  mounted?.root.remove();
  mounted = null;
});

/**
 * Mount a Crepe editor with the review diff plugins registered before create.
 *
 * @param base - Markdown held by the editor document.
 * @returns The created Crepe instance and its root element.
 */
async function mount(base: string): Promise<Mounted> {
  const root = document.createElement('div');
  document.body.appendChild(root);
  const crepe = new Crepe({ root, defaultValue: base });
  registerDiffView(crepe);
  await crepe.create();
  mounted = { crepe, root };
  return mounted;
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

describe('review diff view', () => {
  it('marks inserted text with the added class', async () => {
    const { crepe, root } = await mount('Hello world');
    startDiffReview(crepe.editor, 'Hello brave world');

    const added = textsOf(root, DIFF_ADDED_CLASS).join(' ');
    expect(added).toContain('brave');
  });

  it('marks deleted text with the removed class', async () => {
    const { crepe, root } = await mount('Hello brave world');
    startDiffReview(crepe.editor, 'Hello world');

    const removed = textsOf(root, DIFF_REMOVED_CLASS).join(' ');
    expect(removed).toContain('brave');
  });

  it('marks the root read-only when the review starts', async () => {
    const { crepe, root } = await mount('Hello world');
    startDiffReview(crepe.editor, 'Hello brave world', root);

    expect(root.classList.contains(DIFF_READONLY_CLASS)).toBe(true);
  });

  it('shows no diff marks when base and head are identical', async () => {
    const { crepe, root } = await mount('Hello world');
    startDiffReview(crepe.editor, 'Hello world');

    expect(hasDiffMarks(root)).toBe(false);
  });
});
