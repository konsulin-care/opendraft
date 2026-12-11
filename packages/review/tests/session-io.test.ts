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
    {
      re: 'budi-7k2f',
      id: 'budi-7k2h',
      comment: 'Tightened the wording.',
      revise: { comment: 'Rename this letter.', replace: 'A' },
      at: '2026-11-28T09:10:00Z',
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

  it('writes response id and revise in canonical key order', () => {
    const ordered = serializeSession({
      schema: 'opendraft/review@1',
      base: BASE,
      items: [
        {
          at: '2026-11-28T09:10:00Z',
          commit: APPLIED,
          decision: 'addressed',
          revise: { replace: 'z' },
          comment: 'Done.',
          id: 'budi-7k2h',
          re: 'budi-7k2g',
        },
      ],
    });
    const keys = ['re:', 'id:', 'comment:', 'revise:', 'decision:', 'commit:', 'at:'];
    const positions = keys.map((key) => ordered.search(new RegExp(`^(?: {2}- | {4})${key}`, 'm')));
    expect(positions.every((position) => position >= 0)).toBe(true);
    expect([...positions].sort((a, b) => a - b)).toEqual(positions);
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

const withRevision: ReviewSession = {
  schema: 'opendraft/review@1',
  base: BASE,
  items: [
    {
      id: 'budi-7k2f',
      file: 'blocks/_intro.qmd',
      start: 2,
      end: 3,
      exact: 'B',
      comment: 'Rename this letter.',
      at: '2026-11-27T10:15:00Z',
    },
    {
      re: 'budi-7k2f',
      id: 'sari-8m3a',
      comment: 'Updated wording.',
      revise: { comment: 'Rename this letter, please.' },
      decision: 'addressed',
      commit: APPLIED,
      at: '2026-11-28T09:00:00Z',
    },
    {
      re: 'sari-8m3a',
      id: 'sari-8m3b',
      revise: { replace: 'C' },
      at: '2026-11-28T09:05:00Z',
    },
  ],
};

describe('responses with id and revise', () => {
  it('writes response keys in canonical order', () => {
    const text = serializeSession(withRevision);
    const body = text.slice(text.indexOf('  - re: budi-7k2f'));
    const keys = ['re', 'id', 'comment', 'revise', 'decision', 'commit', 'at'];
    const positions = keys.map((key) =>
      key === 're' ? body.indexOf('re:') : body.indexOf(`    ${key}:`),
    );
    expect(positions.every((position) => position >= 0)).toBe(true);
    expect(positions).toEqual([...positions].sort((a, b) => a - b));
  });

  it('round-trips id and revise unchanged', () => {
    const parsed = parseSession(serializeSession(withRevision));
    expect(parsed.ok).toBe(true);
    if (parsed.ok) {
      expect(parsed.session).toEqual(withRevision);
    }
  });
});

const withMeta: ReviewSession = {
  schema: 'opendraft/review@1',
  base: BASE,
  from: 'Dr. Sari Wulandari',
  summary: 'Ready for review.',
  verdict: 'changes-requested',
  request: { reviewers: ['budi', 'sari-2'], due: '2026-12-01', message: 'Please review' },
  items: [],
};

describe('session verdict and request', () => {
  it('writes verdict and request after summary and before items', () => {
    const text = serializeSession(withMeta);
    const keys = ['schema:', 'base:', 'from:', 'summary:', 'verdict:', 'request:', 'items:'];
    const positions = keys.map((key) => text.search(new RegExp(`^${key}`, 'm')));
    expect(positions.every((position) => position >= 0)).toBe(true);
    expect(positions).toEqual([...positions].sort((a, b) => a - b));
  });

  it('round-trips verdict and request unchanged', () => {
    const parsed = parseSession(serializeSession(withMeta));
    expect(parsed.ok).toBe(true);
    if (parsed.ok) {
      expect(parsed.session.verdict).toBe('changes-requested');
      expect(parsed.session.request).toEqual(withMeta.request);
      expect(parsed.session).toEqual(withMeta);
    }
  });

  it('omits from when unset', () => {
    const text = serializeSession({ schema: 'opendraft/review@1', base: BASE, items: [] });
    expect(text).not.toContain('from:');
  });

  it('round-trips a session from value unchanged', () => {
    const parsed = parseSession(serializeSession(withMeta));
    expect(parsed.ok).toBe(true);
    if (parsed.ok) {
      expect(parsed.session.from).toBe('Dr. Sari Wulandari');
    }
  });
});
