// @vitest-environment jsdom
/**
 * Compact review rows: the transcribed source name is shown in place of the
 * anonymous local handle.
 */
import { describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';

import { ReviewPanel } from './ReviewPanel';
import { AUTHOR_AVATAR_TEST_ID } from './author-avatar';
import { LOCAL_HANDLE } from './review-identity';
import type { ViewThread } from './thread-view';

/** Base commit shared by the test threads. */
const BASE = 'a'.repeat(40);

/**
 * Build one open thread for the compact row tests.
 *
 * @param spec - Fields overriding the thread defaults.
 * @returns A view thread anchored to a single test block.
 */
function thread(spec: Partial<ViewThread> & { id: string }): ViewThread {
  const { id, ...rest } = spec;
  return {
    id,
    author: 'budi',
    kind: 'comment',
    base: BASE,
    at: '2026-11-27T10:00:00Z',
    state: 'open',
    replies: [],
    file: 'blocks/_intro.qmd',
    ...rest,
  };
}

/**
 * Render the review panel with one or more threads.
 *
 * @param threads - Threads shown by the panel.
 * @returns The testing-library render result.
 */
function renderRows(threads: readonly ViewThread[]) {
  return render(
    <ReviewPanel
      threads={threads}
      me="budi"
      canPush
      blockOrder={['blocks/_intro.qmd']}
      viewportHeight={600}
    />,
  );
}

describe('ReviewPanel compact rows', () => {
  it('renders the avatar, author and excerpt in a single dense row', () => {
    renderRows([thread({ id: 'dense', comment: 'Fix the typo here' })]);

    const compact = screen.getByTestId('thread-compact');
    const avatar = screen.getByTestId(AUTHOR_AVATAR_TEST_ID);
    const author = screen.getByTestId('thread-author');
    const excerpt = screen.getByTestId('thread-excerpt');

    expect(avatar.parentElement).toBe(compact);
    expect(author.parentElement).toBe(excerpt.parentElement);
    expect(excerpt.parentElement).toHaveClass('line-clamp-2');
    expect(author).toHaveClass('font-medium');
    expect(screen.queryByTestId('review-progress')).toBeNull();
  });

  it('renders no review progress element', () => {
    renderRows([thread({ id: 'no-progress' })]);

    expect(screen.queryByTestId('review-progress')).toBeNull();
  });

  it('shows the transcribed source name instead of Anonymous', () => {
    renderRows([thread({ id: 'transcribed', author: LOCAL_HANDLE, from: 'Abua' })]);

    expect(screen.getByTestId('thread-author')).toHaveTextContent('Abua');
  });

  it('shows Anonymous for an untranscribed local thread', () => {
    renderRows([thread({ id: 'local', author: LOCAL_HANDLE })]);

    expect(screen.getByTestId('thread-author')).toHaveTextContent('Anonymous');
  });
});
