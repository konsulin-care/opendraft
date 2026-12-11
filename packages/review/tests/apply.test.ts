import { describe, expect, it } from 'vitest';
import { applyAccepted } from '../src/apply';
import type { AcceptedSuggestion } from '../src/apply';

function suggestion(
  overrides: Partial<AcceptedSuggestion> & Pick<AcceptedSuggestion, 'id' | 'start' | 'end'>,
): AcceptedSuggestion {
  return { exact: '', replace: '', ...overrides };
}

describe('applyAccepted', () => {
  it('applies two non-overlapping suggestions in one pass with correct final text', () => {
    const text = 'The quick brown fox jumps over the lazy dog.';
    const result = applyAccepted(text, [
      suggestion({
        id: 'a',
        start: 4,
        end: 9,
        exact: 'quick',
        replace: 'slow',
      }),
      suggestion({
        id: 'b',
        start: 35,
        end: 39,
        exact: 'lazy',
        replace: 'sleepy',
      }),
    ]);

    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.text).toBe('The slow brown fox jumps over the sleepy dog.');
    }
  });

  it('returns the ids of two overlapping suggestions as a conflict and leaves text untouched', () => {
    const text = 'Hello world';
    const result = applyAccepted(text, [
      suggestion({ id: 'a', start: 0, end: 5, exact: 'Hello', replace: 'Hi' }),
      suggestion({ id: 'b', start: 3, end: 8, exact: 'lo wo', replace: 'X' }),
    ]);

    expect(result).toEqual({
      ok: false,
      conflicts: [['a', 'b']],
      outdated: [],
    });
  });

  it('reports a suggestion as outdated when the text at its range no longer equals exact', () => {
    const text = 'Hello world';
    const result = applyAccepted(text, [
      suggestion({ id: 'a', start: 0, end: 5, exact: 'Howdy', replace: 'Hi' }),
    ]);

    expect(result).toEqual({ ok: false, conflicts: [], outdated: ['a'] });
  });
});
