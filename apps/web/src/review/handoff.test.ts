import { describe, expect, it } from 'vitest';
import type { ReviewRound } from '@opendraft/review';
import type { Thread } from '@opendraft/review';
import { buildHandoffMessage, roundPointCounts } from './handoff';

const ORIGIN = 'https://publish.example.tld';

/** Minimal round with a half-open time interval. */
function round(start: string, end: string | null): ReviewRound {
  return {
    index: 1,
    path: '_review/20261120-090000-budi.yml',
    author: 'budi',
    base: '0000000000000000000000000000000000000000',
    start,
    end,
    reviewers: ['@sari'],
    verdicts: {},
    sessions: [],
    awaiting: [],
    overdue: false,
  };
}

/** Minimal thread carrying only what the count needs. */
function thread(at: string, state: Thread['state'], retracted?: boolean): Thread {
  return {
    id: at,
    author: 'sari',
    kind: 'comment',
    base: '0000000000000000000000000000000000000000',
    at,
    state,
    retracted,
    replies: [],
  };
}

describe('buildHandoffMessage links', () => {
  it('links the pull request when a pull number is given', () => {
    const message = buildHandoffMessage({
      origin: ORIGIN,
      owner: 'username',
      repo: 'my-manuscript',
      pull: 12,
      roundIndex: 2,
      reviewers: ['@sari', 'Budi'],
    });
    expect(message).toContain('Round 2 review request');
    expect(message).toContain('https://publish.example.tld/username/my-manuscript/pull/12');
  });

  it('links the compare view when base and head are given', () => {
    const message = buildHandoffMessage({
      origin: ORIGIN,
      owner: 'username',
      repo: 'my-manuscript',
      base: 'v1.2.0',
      head: 'revision-3',
      roundIndex: 3,
      reviewers: [],
    });
    expect(message).toContain(
      'https://publish.example.tld/username/my-manuscript/compare/v1.2.0...revision-3',
    );
  });

  it('falls back to the repository link without a pull or compare route', () => {
    const message = buildHandoffMessage({
      origin: ORIGIN,
      owner: 'username',
      repo: 'my-manuscript',
      roundIndex: 1,
      reviewers: ['@sari'],
    });
    expect(message).toContain('https://publish.example.tld/username/my-manuscript');
  });
});

describe('buildHandoffMessage details', () => {
  it('adds the point counts, due date and message when given', () => {
    const message = buildHandoffMessage({
      origin: ORIGIN,
      owner: 'username',
      repo: 'my-manuscript',
      pull: 12,
      roundIndex: 1,
      reviewers: ['@sari'],
      due: '2026-12-01',
      message: 'Please focus on the methods section.',
      counts: { resolved: 5, open: 2 },
    });
    expect(message).toContain('7 points: 5 resolved, 2 open');
    expect(message).toContain('Due 2026-12-01');
    expect(message).toContain('Please focus on the methods section.');
  });

  it('omits counts, due date and message when they are absent', () => {
    const message = buildHandoffMessage({
      origin: ORIGIN,
      owner: 'username',
      repo: 'my-manuscript',
      roundIndex: 1,
      reviewers: [],
    });
    expect(message).not.toContain('points:');
    expect(message).not.toContain('Due ');
  });
});

describe('roundPointCounts', () => {
  it('counts open and resolved non-retracted threads inside the round', () => {
    const counts = roundPointCounts(round('20261120-090000', '20261121-090000'), [
      thread('2026-11-20T10:00:00Z', 'open'),
      thread('2026-11-20T11:00:00Z', 'accepted'),
      thread('2026-11-20T12:00:00Z', 'resolved'),
      thread('2026-11-20T13:00:00Z', 'open', true),
      thread('2026-11-21T10:00:00Z', 'open'),
    ]);
    expect(counts).toEqual({ resolved: 2, open: 1 });
  });
});
