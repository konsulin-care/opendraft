import { describe, expect, it } from 'vitest';

import { extractMentions, threadMentions } from '../src/mentions';
import type { Thread } from '../src/threads';

const BASE = 'a'.repeat(40);

/**
 * Build a minimal thread for mention checks.
 *
 * @param overrides - Fields to override on the default thread.
 * @returns A folded thread with an empty reply list by default.
 */
function thread(overrides: Partial<Thread> = {}): Thread {
  return {
    id: 'budi-1',
    author: 'budi',
    kind: 'comment',
    base: BASE,
    at: '2026-01-01T09:00:00Z',
    state: 'open',
    replies: [],
    ...overrides,
  };
}

describe('extractMentions', () => {
  it('returns unique logins from @login tokens', () => {
    expect(extractMentions('Thanks @alice and @bob, also @alice!')).toEqual([
      'alice',
      'bob',
    ]);
  });

  it('ignores emails', () => {
    expect(extractMentions('Mail alice@example.com or @carol.')).toEqual(['carol']);
  });

  it('ignores inline code', () => {
    expect(extractMentions('Use `@alice` here, not `@bob`, but ping @carol.')).toEqual([
      'carol',
    ]);
  });

  it('ignores fenced code blocks', () => {
    const markdown = [
      'Before @alice',
      '```ts',
      'const owner = "@bob";',
      '```',
      'After @carol',
    ].join('\n');
    expect(extractMentions(markdown)).toEqual(['alice', 'carol']);
  });

  it('accepts hyphens and rejects invalid login characters', () => {
    expect(extractMentions('@valid-login2 and @bad_login')).toEqual(['valid-login2']);
  });
});

describe('threadMentions', () => {
  it('checks the root comment case-insensitively', () => {
    expect(threadMentions(thread({ comment: 'ping @Alice please' }), 'alice')).toBe(
      true,
    );
    expect(threadMentions(thread({ comment: 'ping @alice' }), 'Alice')).toBe(true);
  });

  it('checks non-retracted replies', () => {
    const withReply = thread({
      replies: [
        {
          author: 'sari',
          at: '2026-01-01T10:00:00Z',
          applied: false,
          comment: 'Ping @alice',
        },
      ],
    });
    expect(threadMentions(withReply, 'alice')).toBe(true);
  });

  it('ignores retracted replies', () => {
    const withRetracted = thread({
      replies: [
        {
          author: 'sari',
          at: '2026-01-01T10:00:00Z',
          applied: false,
          retracted: true,
          comment: 'Ping @alice',
        },
      ],
    });
    expect(threadMentions(withRetracted, 'alice')).toBe(false);
  });

  it('returns false without a mention', () => {
    expect(threadMentions(thread({ comment: 'No mention here' }), 'alice')).toBe(false);
  });
});
