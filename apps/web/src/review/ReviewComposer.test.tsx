// @vitest-environment jsdom
/**
 * ReviewComposer tests: adding a comment thread from a captured anchor,
 * block/manuscript level comments without a text anchor, the single comment
 * field, the disabled Add button while the comment is blank, and the clamped
 * quote preview with its Show more/Show less toggle.
 */
import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { serializeSession } from '@opendraft/review';
import { MemoryWorkspace } from '@opendraft/workspace';

import { createMemoryDraftStorage, createReviewDraftStore, reviewDraftStorageKey } from './draft-store';
import type { ReviewDraftStore } from './draft-store';
import { ReviewComposer } from './ReviewComposer';
import type { ComposerAnchor } from './ReviewComposer';
import { ReviewProvider, useOptionalReviewContext } from './review-context';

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

/** Manuscript directory of the provider-backed composer cases. */
const DIR = 'manuscripts/composer';

/** Session carrying a thread author and the reviewers of the latest round. */
const SESSION_PATH = `${DIR}/_review/20261127-100000-sari.yml`;
const SESSION = serializeSession({
  schema: 'opendraft/review@1',
  base: BASE,
  request: { reviewers: ['@cara', '@dani'] },
  items: [
    {
      id: 'sari-7k2f',
      file: 'blocks/_intro.qmd',
      start: 0,
      end: 4,
      exact: 'Body',
      comment: 'Please check this.',
      at: '2026-11-27T10:00:00Z',
    },
  ],
});

/** Loading flag of the provider, used to await the loaded participants. */
function LoadingProbe() {
  const review = useOptionalReviewContext();
  return <span data-testid="review-loading">{String(review?.loading ?? true)}</span>;
}

/** Render the composer inside a provider holding one review session. */
async function renderWithParticipants(): Promise<HTMLElement> {
  const workspace = new MemoryWorkspace();
  await workspace.writeFile(SESSION_PATH, SESSION);
  render(
    <ReviewProvider
      workspace={workspace}
      manuscriptDir={DIR}
      login="budi"
      canPush={false}
      storage={createMemoryDraftStorage()}
      base={BASE}
    >
      <LoadingProbe />
      <ReviewComposer onAdd={() => undefined} me="budi" />
    </ReviewProvider>,
  );
  await waitFor(() => expect(screen.getByTestId('review-loading')).toHaveTextContent('false'));
  return screen.getByTestId('composer-comment');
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

describe('ReviewComposer fields', () => {
  it('renders one comment textarea and no replacement field', async () => {
    await renderComposer(ANCHOR);

    expect(screen.getByTestId('composer-comment')).toBeInTheDocument();
    expect(screen.queryByTestId('composer-replace')).not.toBeInTheDocument();
    expect(screen.queryByText(/suggest replacement/i)).not.toBeInTheDocument();
  });
});

describe('ReviewComposer Add availability', () => {
  it('disables Add until the comment is non-blank', async () => {
    await renderComposer(ANCHOR);
    const add = screen.getByTestId('composer-add');

    expect(add).toBeDisabled();

    fireEvent.change(screen.getByTestId('composer-comment'), { target: { value: '   ' } });
    expect(add).toBeDisabled();

    fireEvent.change(screen.getByTestId('composer-comment'), { target: { value: 'Noted.' } });
    expect(add).toBeEnabled();
  });
});

describe('ReviewComposer quote clamping', () => {
  const LONG_QUOTE = ['one', 'two', 'three', 'four', 'five'].join('\n');

  it('clamps a long quote and expands it with the Show more toggle', async () => {
    await renderComposer({ ...ANCHOR, exact: LONG_QUOTE });
    const quote = screen.getByTestId('composer-quote');

    expect(quote).toHaveClass('line-clamp-3');
    expect(quote).toHaveTextContent('five');

    fireEvent.click(screen.getByRole('button', { name: 'Show more' }));
    expect(quote).not.toHaveClass('line-clamp-3');
    expect(quote).toHaveTextContent('five');

    fireEvent.click(screen.getByRole('button', { name: 'Show less' }));
    expect(quote).toHaveClass('line-clamp-3');
  });

  it('does not add a toggle for a short quote', async () => {
    await renderComposer(ANCHOR);

    expect(screen.queryByRole('button', { name: 'Show more' })).not.toBeInTheDocument();
  });
});

describe('ReviewComposer mentions', () => {
  it('suggests participants while typing @ and inserts the picked login', async () => {
    const field = await renderWithParticipants();

    expect(screen.queryByTestId('mention-suggestions')).not.toBeInTheDocument();

    fireEvent.change(field, { target: { value: 'Ping @' } });
    expect(await screen.findByTestId('mention-suggestions')).toBeInTheDocument();
    expect(screen.getByRole('option', { name: '@sari' })).toBeInTheDocument();
    expect(screen.getByRole('option', { name: '@cara' })).toBeInTheDocument();

    fireEvent.click(screen.getByRole('option', { name: '@sari' }));
    expect(field).toHaveValue('Ping @sari ');
    expect(screen.queryByTestId('mention-suggestions')).not.toBeInTheDocument();
  });

  it('suggests nothing without a review provider', async () => {
    await renderComposer(ANCHOR);

    fireEvent.change(screen.getByTestId('composer-comment'), { target: { value: 'Ping @' } });

    expect(screen.queryByTestId('mention-suggestions')).not.toBeInTheDocument();
  });
});
