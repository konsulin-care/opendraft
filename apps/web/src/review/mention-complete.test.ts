/**
 * mention-complete tests: reading the partial login at the caret and narrowing
 * the participants of a manuscript to the matching logins.
 */
import { describe, expect, it } from 'vitest';

import type { ReviewRound } from '@opendraft/review';

import { completeMention, mentionParticipants, mentionQuery } from './mention-complete';

describe('mentionQuery', () => {
  it('returns the partial login after an @ at the caret', () => {
    expect(mentionQuery('Hi @sar', 7)).toBe('sar');
  });

  it('returns an empty partial login right after the @', () => {
    expect(mentionQuery('Hi @', 4)).toBe('');
  });

  it('returns null when the caret is not inside a mention', () => {
    expect(mentionQuery('Hi sari', 7)).toBeNull();
  });

  it('returns null after a mention is closed by a space', () => {
    expect(mentionQuery('Hi @sari there', 14)).toBeNull();
  });

  it('returns null for an email address', () => {
    expect(mentionQuery('mail sari@example', 17)).toBeNull();
  });

  it('returns null when the caret is outside the text', () => {
    expect(mentionQuery('Hi @sari', 20)).toBeNull();
    expect(mentionQuery('Hi @sari', -1)).toBeNull();
  });
});

describe('completeMention', () => {
  const PARTICIPANTS = ['Sari', 'budi', 'sari', 'cara', 'dani'];

  it('lists participants whose login starts with the query', () => {
    expect(completeMention(PARTICIPANTS, 'sa', 'budi')).toEqual(['Sari']);
  });

  it('matches the query case-insensitively', () => {
    expect(completeMention(PARTICIPANTS, 'SA', 'budi')).toEqual(['Sari']);
  });

  it('excludes the viewer', () => {
    expect(completeMention(PARTICIPANTS, '', 'Budi')).toEqual(['Sari', 'cara', 'dani']);
  });

  it('lists every participant for an empty query without duplicates', () => {
    expect(completeMention(PARTICIPANTS, '', 'nobody')).toEqual([
      'Sari',
      'budi',
      'cara',
      'dani',
    ]);
  });

  it('returns no suggestions when nothing matches', () => {
    expect(completeMention(PARTICIPANTS, 'zz', 'budi')).toEqual([]);
  });
});

describe('mentionParticipants', () => {
  /** Build a round with the given reviewers. */
  function round(reviewers: string[]): ReviewRound {
    return {
      index: 1,
      path: 'manuscripts/paper/_review/20261127-100000-cara.yml',
      author: 'cara',
      base: 'a'.repeat(40),
      start: '20261127-100000',
      end: null,
      reviewers,
      sessions: [],
      verdicts: {},
      awaiting: [],
      overdue: false,
    };
  }

  it('strips the leading @ of reviewer logins from the latest round', () => {
    expect(mentionParticipants([], [round(['@sari', '@budi'])])).toEqual(['sari', 'budi']);
  });

  it('skips display-name reviewer entries', () => {
    expect(mentionParticipants([], [round(['@sari', 'Dr. Sari Wulandari'])])).toEqual(['sari']);
  });
});
