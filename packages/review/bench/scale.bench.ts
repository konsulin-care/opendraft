import { bench, describe } from 'vitest';

import { anchorItem } from '../src/anchor';
import { renderResponse } from '../src/export';
import { foldRounds } from '../src/rounds';
import type { ReviewItem, ReviewSession, ThreadItem } from '../src/session-io';
import { foldThreads } from '../src/threads';
import type { FoldSession, ThreadDecider } from '../src/threads';

const BASE = 'a'.repeat(40);
const THREAD_COUNT = 500;
const DIR = 'manuscripts/scaling/_review';
const NOW = new Date('2026-02-01T00:00:00Z');

const allowAll: ThreadDecider = () => true;

/**
 * Format an index as a four digit token suffix.
 *
 * @param index - Thread index.
 * @returns Zero-padded decimal string.
 */
function pad(index: number): string {
  return String(index).padStart(4, '0');
}

/**
 * Build the manuscript text the benchmark threads anchor against.
 *
 * @returns Paragraphs with one unique token per thread.
 */
function buildText(): string {
  return Array.from(
    { length: THREAD_COUNT },
    (_, index) =>
      `Paragraph ${index} discusses token-${pad(index)} in enough detail to anchor against.`,
  ).join('\n\n');
}

/**
 * Build one text-anchored thread item.
 *
 * @param index - Thread index.
 * @param text - Manuscript text containing the thread's token.
 * @returns A schema-valid thread item.
 */
function threadItem(index: number, text: string): ThreadItem {
  const token = `token-${pad(index)}`;
  const start = text.indexOf(token);
  const end = start + token.length;
  return {
    id: `budi-${index}`,
    file: 'index.qmd',
    start,
    end,
    exact: token,
    prefix: text.slice(Math.max(0, start - 32), start),
    suffix: text.slice(end, end + 32),
    comment: `Comment ${index} asks for a revision of ${token}.`,
    at: '2026-01-01T00:00:00Z',
  };
}

/**
 * Build a revision response that replaces a thread comment.
 *
 * @param index - Thread index being revised.
 * @param at - Timestamp of the revision session.
 * @returns A response item targeting the thread.
 */
function revisionItem(index: number, at: string): ReviewItem {
  return {
    re: `budi-${index}`,
    revise: { comment: `Revised comment ${index} after the review round.` },
    at,
  };
}

/**
 * Build the three review sessions used by every benchmark.
 *
 * The first session opens 500 threads; the next two are revision sessions that
 * revise alternating halves and open their own rounds.
 *
 * @returns Session files ready for folding.
 */
function buildSessions(): FoldSession[] {
  const text = buildText();
  const threads = Array.from({ length: THREAD_COUNT }, (_, index) =>
    threadItem(index, text),
  );
  const even = Array.from({ length: THREAD_COUNT / 2 }, (_, offset) =>
    revisionItem(offset * 2, '2026-01-02T00:00:00Z'),
  );
  const odd = Array.from({ length: THREAD_COUNT / 2 }, (_, offset) =>
    revisionItem(offset * 2 + 1, '2026-01-03T00:00:00Z'),
  );

  const session = (
    items: ReviewItem[],
    message: string,
  ): ReviewSession => ({
    schema: 'opendraft/review@1',
    base: BASE,
    summary: message,
    request: { reviewers: ['@cara', '@dodi'] },
    items,
  });

  return [
    {
      path: `${DIR}/20260101-000000-budi.yml`,
      session: session(threads, 'Opening round'),
    },
    {
      path: `${DIR}/20260102-000000-budi.yml`,
      session: session(even, 'Second round revisions'),
    },
    {
      path: `${DIR}/20260103-000000-budi.yml`,
      session: session(odd, 'Third round revisions'),
    },
  ];
}

const text = buildText();
const sessions = buildSessions();
const anchoredItems = Array.from({ length: THREAD_COUNT }, (_, index) =>
  threadItem(index, text),
);
const folded = foldThreads(sessions, allowAll);

describe('review scale', () => {
  bench('foldThreads: 500 threads over 3 revision sessions', () => {
    foldThreads(sessions, allowAll);
  });

  bench('foldRounds: 3 rounds over 3 revision sessions', () => {
    foldRounds(sessions, NOW);
  });

  bench('anchoring: 500 text-anchored threads', () => {
    for (const item of anchoredItems) {
      anchorItem(item, text);
    }
  });

  bench('renderResponse: 500 threads over 3 revision sessions', () => {
    renderResponse({
      threads: folded.threads,
      sessions,
      blockOrder: [],
    });
  });
});
