import { describe, expect, it } from 'vitest';

import { parseSession, serializeSession } from '../src/session-io';
import type { ReviewSession } from '../src/session-io';

const BASE = 'a'.repeat(40);
const APPLIED = 'b'.repeat(40);

const session: ReviewSession = {
  schema: 'opendraft/review@1',
  base: BASE,
  summary: 'Overall the intro reads well.\n\nA couple of notes below.',
  items: [
    {
      id: 'budi-7k2f',
      file: 'blocks/_intro.qmd',
      start: 2,
      end: 3,
      exact: 'B',
      prefix: 'A',
      suffix: 'C',
      comment: 'Rename this letter.',
      at: '2026-11-27T10:15:00Z',
    },
    {
      id: 'budi-7k2g',
      file: 'blocks/_intro.qmd',
      start: 10,
      end: 12,
      exact: 'xy',
      replace: 'z',
      base: BASE,
      at: '2026-11-27T10:16:00Z',
    },
    {
      re: 'budi-7k2f',
      comment: 'Agreed, done.',
      decision: 'resolved',
      at: '2026-11-28T09:00:00Z',
    },
    {
      re: 'budi-7k2g',
      decision: 'accepted',
      commit: APPLIED,
      at: '2026-11-28T09:05:00Z',
    },
  ],
};

describe('serializeSession', () => {
  it('starts with the review schema identifier', () => {
    const text = serializeSession(session);
    expect(text.startsWith('schema: opendraft/review@1')).toBe(true);
  });

  it('round-trips through parseSession without losing data', () => {
    const text = serializeSession(session);
    const parsed = parseSession(text);
    expect(parsed.ok).toBe(true);
    if (parsed.ok) {
      expect(parsed.session).toEqual(session);
    }
  });
});

describe('parseSession', () => {
  it('reports malformed YAML instead of throwing', () => {
    const parsed = parseSession('items: [unclosed');
    expect(parsed.ok).toBe(false);
    if (!parsed.ok) {
      expect(parsed.errors.length).toBeGreaterThan(0);
      expect(parsed.errors[0]?.message).toBeTruthy();
    }
  });

  it('reports field paths for a schema-invalid session', () => {
    const parsed = parseSession(
      [
        'schema: opendraft/review@1',
        'base: not-a-sha',
        'items:',
        '  - id: budi-7k2f',
        '    comment: missing required fields',
        '',
      ].join('\n'),
    );
    expect(parsed.ok).toBe(false);
    if (!parsed.ok) {
      const paths = parsed.errors.map((error) => error.path);
      expect(paths).toContain('base');
      expect(paths).toContain('items.0.at');
      expect(parsed.errors.every((error) => error.message.length > 0)).toBe(true);
    }
  });

  it('reports an empty document as schema-invalid', () => {
    const parsed = parseSession('');
    expect(parsed.ok).toBe(false);
  });
});
