// @vitest-environment jsdom
/**
 * ReviewComposer tests: adding a comment thread from a captured anchor, adding
 * a suggestion when a replacement is entered, block/manuscript level comments
 * without a text anchor, and the disabled Add button while both fields are empty.
 */
import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';

import { createMemoryDraftStorage, createReviewDraftStore, reviewDraftStorageKey } from './draft-store';
import type { ReviewDraftStore } from './draft-store';
import { ReviewComposer } from './ReviewComposer';
import type { ComposerAnchor } from './ReviewComposer';

/** Base commit SHA shared by fixtures. */
const BASE = 'a'.repeat(40);

/** Captured anchor over the word "quote" in a block file. */
const ANCHOR: ComposerAnchor = {
  file: 'blocks/_intro.qmd',
  start: 10,
  end: 15,
  exact: 'quote',
  prefix: 'the ',
  suffix: ' sits',
};

/** Build a draft store the composer can add to. */
async function makeStore(): Promise<ReviewDraftStore> {
  const storage = createMemoryDraftStorage();
  const key = reviewDraftStorageKey('acme/paper', 'paper');
  return createReviewDraftStore(storage, key, { login: 'budi', base: BASE }).load();
}

/** Render the composer wired to a real draft store. */
async function renderComposer(anchor?: ComposerAnchor) {
  const store = await makeStore();
  const onAdd = vi.fn((input: Parameters<ReviewDraftStore['addItem']>[0]) => store.addItem(input));
  render(<ReviewComposer anchor={anchor} onAdd={onAdd} />);
  return { store, onAdd };
}

describe('ReviewComposer comments', () => {
  it('adds a comment thread with the selected quote to the draft', async () => {
    const { store } = await renderComposer(ANCHOR);

    fireEvent.change(screen.getByTestId('composer-comment'), {
      target: { value: 'Please tighten this.' },
    });
    fireEvent.click(screen.getByTestId('composer-add'));

    const items = store.items();
    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({
      file: 'blocks/_intro.qmd',
      start: 10,
      end: 15,
      exact: 'quote',
      prefix: 'the ',
      suffix: ' sits',
      comment: 'Please tighten this.',
    });
    expect(items[0]?.replace).toBeUndefined();
  });

});

describe('ReviewComposer anchor levels', () => {
  it('adds a manuscript-level comment when no anchor is given', async () => {
    const { store } = await renderComposer();

    fireEvent.change(screen.getByTestId('composer-comment'), {
      target: { value: 'General remark.' },
    });
    fireEvent.click(screen.getByTestId('composer-add'));

    const items = store.items();
    expect(items).toHaveLength(1);
    expect(items[0]?.comment).toBe('General remark.');
    expect(items[0]?.file).toBeUndefined();
    expect(items[0]?.exact).toBeUndefined();
  });

});

describe('ReviewComposer block-level comments', () => {
  it('adds a block-level comment when the anchor has only a file', async () => {
    const { store } = await renderComposer({ file: 'blocks/_intro.qmd' });

    fireEvent.change(screen.getByTestId('composer-comment'), {
      target: { value: 'This whole block is unclear.' },
    });
    fireEvent.click(screen.getByTestId('composer-add'));

    const items = store.items();
    expect(items[0]?.file).toBe('blocks/_intro.qmd');
    expect(items[0]?.start).toBeUndefined();
    expect(items[0]?.end).toBeUndefined();
    expect(items[0]?.exact).toBeUndefined();
    expect(items[0]?.prefix).toBeUndefined();
    expect(items[0]?.suffix).toBeUndefined();
  });
});

describe('ReviewComposer insertion points', () => {
  it('adds an insertion point when the anchor has an empty exact text', async () => {
    const { store } = await renderComposer({
      file: 'blocks/_intro.qmd',
      start: 4,
      end: 4,
      exact: '',
      prefix: 'the ',
      suffix: ' sits',
    });

    fireEvent.change(screen.getByTestId('composer-comment'), {
      target: { value: 'Missing sentence here.' },
    });
    fireEvent.click(screen.getByTestId('composer-add'));

    const item = store.items()[0];
    expect(item).toMatchObject({ start: 4, end: 4, exact: '' });
  });
});

describe('ReviewComposer suggestions', () => {
  it('adds a suggestion with replace when a replacement is entered', async () => {
    const { store } = await renderComposer(ANCHOR);

    fireEvent.change(screen.getByTestId('composer-comment'), {
      target: { value: 'Stronger word.' },
    });
    fireEvent.change(screen.getByTestId('composer-replace'), {
      target: { value: 'excerpt' },
    });
    fireEvent.click(screen.getByTestId('composer-add'));

    const items = store.items();
    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({ exact: 'quote', replace: 'excerpt' });
  });
});

describe('ReviewComposer Add availability', () => {
  it('disables Add while both comment and replacement are empty', async () => {
    await renderComposer(ANCHOR);
    const add = screen.getByTestId('composer-add');

    expect(add).toBeDisabled();

    fireEvent.change(screen.getByTestId('composer-comment'), { target: { value: '   ' } });
    expect(add).toBeDisabled();

    fireEvent.change(screen.getByTestId('composer-comment'), { target: { value: 'Noted.' } });
    expect(add).toBeEnabled();
  });
});
