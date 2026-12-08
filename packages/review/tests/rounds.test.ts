import { describe, expect, it } from 'vitest';

import { foldRounds } from '../src/rounds';
import type { FoldSession } from '../src/threads';
import type { ReviewSession } from '../src/session-io';

const BASE = 'a'.repeat(40);
const DIR = 'manuscripts/x/_review';

/**
 * Build a session with an optional verdict and request.
 *
 * @param extras - Optional verdict and request of the session.
 * @returns A schema-valid review session.
 */
function session(extras: Partial<ReviewSession> = {}): ReviewSession {
  return { schema: 'opendraft/review@1', base: BASE, items: [], ...extras };
}

/**
 * Build a folded session entry for a file name.
 *
 * @param name - Session file name, without the directory.
 * @param extras - Optional verdict and request of the session.
 * @returns A folded session pointing at `<DIR>/<name>`.
 */
function entry(name: string, extras: Partial<ReviewSession> = {}): FoldSession {
  return { path: `${DIR}/${name}`, session: session(extras) };
}

const budiRoundOne = entry('20260101-000000-budi.yml', {
  request: { reviewers: ['@cara', '@dodi'], due: '2026-01-05' },
});
const caraComment = entry('20260102-000000-cara.yml', { verdict: 'comment' });
const caraApprove = entry('20260103-000000-cara.yml', { verdict: 'approve' });
const dodiRoundTwo = entry('20260104-000000-dodi.yml', {
  verdict: 'changes-requested',
  request: { reviewers: ['@budi'] },
});
const budiApprove = entry('20260105-000000-budi.yml', { verdict: 'approve' });

describe('foldRounds round boundaries', () => {
  it('starts a round at each request session in file timestamp order', () => {
    const rounds = foldRounds(
      [dodiRoundTwo, caraComment, budiRoundOne, budiApprove, caraApprove],
      new Date('2026-01-02T00:00:00Z'),
    );

    expect(rounds.map((round) => round.start)).toEqual([
      '20260101-000000',
      '20260104-000000',
    ]);
    expect(rounds.map((round) => round.path)).toEqual([
      budiRoundOne.path,
      dodiRoundTwo.path,
    ]);
    expect(rounds.map((round) => round.index)).toEqual([1, 2]);
    expect(rounds.map((round) => round.author)).toEqual(['budi', 'dodi']);
    expect(rounds.map((round) => round.reviewers)).toEqual([
      ['@cara', '@dodi'],
      ['@budi'],
    ]);
  });

  it('assigns later sessions to the latest round started at or before them', () => {
    const rounds = foldRounds(
      [dodiRoundTwo, caraComment, budiRoundOne, budiApprove, caraApprove],
      new Date('2026-01-02T00:00:00Z'),
    );

    expect(rounds[0]?.sessions).toEqual([
      budiRoundOne.path,
      caraComment.path,
      caraApprove.path,
    ]);
    expect(rounds[1]?.sessions).toEqual([dodiRoundTwo.path, budiApprove.path]);
    expect(rounds.map((round) => round.end)).toEqual([
      '20260104-000000',
      null,
    ]);
  });
});

describe('foldRounds request metadata', () => {
  it('keeps the due date and message of the opening request', () => {
    const messenger = entry('20260101-000000-budi.yml', {
      request: { reviewers: ['@cara'], due: '2026-02-01', message: 'Please look' },
    });

    const rounds = foldRounds([messenger], new Date('2026-01-02T00:00:00Z'));

    expect(rounds[0]?.due).toBe('2026-02-01');
    expect(rounds[0]?.message).toBe('Please look');
    expect(rounds[0]?.base).toBe(BASE);
  });

  it('ignores sessions that start before the first request', () => {
    const early = entry('20251231-000000-zara.yml', { verdict: 'approve' });

    const rounds = foldRounds(
      [early, budiRoundOne],
      new Date('2026-01-02T00:00:00Z'),
    );

    expect(rounds).toHaveLength(1);
    expect(rounds[0]?.sessions).toEqual([budiRoundOne.path]);
    expect(rounds[0]?.verdicts).toEqual({});
  });
});

describe('foldRounds verdicts', () => {
  it('reports each reviewer latest verdict within the round', () => {
    const rounds = foldRounds(
      [dodiRoundTwo, caraComment, budiRoundOne, budiApprove, caraApprove],
      new Date('2026-01-02T00:00:00Z'),
    );

    expect(rounds[0]?.verdicts).toEqual({ cara: 'approve' });
    expect(rounds[1]?.verdicts).toEqual({
      dodi: 'changes-requested',
      budi: 'approve',
    });
  });

  it('keys a transcribed verdict by its from name, not the file login', () => {
    const request = entry('20260101-000000-budi.yml', {
      request: { reviewers: ['Dr. Sari'] },
    });
    const transcribed = entry('20260102-000000-budi.yml', {
      from: 'dr. sari',
      verdict: 'changes-requested',
    });

    const rounds = foldRounds(
      [request, transcribed],
      new Date('2026-01-02T00:00:00Z'),
    );

    expect(rounds[0]?.verdicts).toEqual({ 'dr. sari': 'changes-requested' });
  });

  it('resets verdicts at a new round', () => {
    const rounds = foldRounds(
      [budiRoundOne, caraApprove, dodiRoundTwo],
      new Date('2026-01-02T00:00:00Z'),
    );

    expect(rounds[0]?.verdicts).toEqual({ cara: 'approve' });
    expect(rounds[1]?.verdicts).toEqual({ dodi: 'changes-requested' });
  });
});

describe('foldRounds awaiting and overdue', () => {
  it('lists named reviewers without approve or changes-requested as awaiting', () => {
    const rounds = foldRounds(
      [budiRoundOne, caraApprove],
      new Date('2026-01-02T00:00:00Z'),
    );

    expect(rounds[0]?.awaiting).toEqual(['@dodi']);
  });

  it('matches an at-login reviewer to a session without from', () => {
    const request = entry('20260101-000000-budi.yml', {
      request: { reviewers: ['@sari'] },
    });
    const approved = entry('20260102-000000-sari.yml', { verdict: 'approve' });

    const rounds = foldRounds(
      [request, approved],
      new Date('2026-01-02T00:00:00Z'),
    );

    expect(rounds[0]?.awaiting).toEqual([]);
  });

  it('matches a display name to a transcribed from name whatever the file login', () => {
    const request = entry('20260101-000000-budi.yml', {
      request: { reviewers: ['Dr. Sari'] },
    });
    const transcribed = entry('20260102-000000-budi.yml', {
      from: 'dr. sari',
      verdict: 'changes-requested',
    });

    const rounds = foldRounds(
      [request, transcribed],
      new Date('2026-01-02T00:00:00Z'),
    );

    expect(rounds[0]?.awaiting).toEqual([]);
  });

});

describe('foldRounds overdue', () => {
  it('marks the round overdue when the due date passed and someone is awaiting', () => {
    const rounds = foldRounds(
      [budiRoundOne, caraApprove],
      new Date('2026-01-06T00:00:00Z'),
    );

    expect(rounds[0]?.awaiting).toEqual(['@dodi']);
    expect(rounds[0]?.overdue).toBe(true);
  });

  it('keeps the round on time before the UTC end of the due day', () => {
    const rounds = foldRounds(
      [budiRoundOne, caraApprove],
      new Date('2026-01-05T23:00:00Z'),
    );

    expect(rounds[0]?.overdue).toBe(false);
  });

  it('is not overdue when nobody is awaiting', () => {
    const rounds = foldRounds(
      [budiRoundOne, caraApprove, entry('20260102-120000-dodi.yml', {
        verdict: 'changes-requested',
      })],
      new Date('2026-02-06T00:00:00Z'),
    );

    expect(rounds[0]?.awaiting).toEqual([]);
    expect(rounds[0]?.overdue).toBe(false);
  });
});
