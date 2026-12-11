import { describe, expect, it } from 'vitest';

import { renderResponse } from '../src/export';
import type { ResponseExportInput } from '../src/export';
import { collapsedAcceptedLine } from '../src/export-points';
import { foldThreads } from '../src/threads';
import type { FoldSession, ThreadDecider } from '../src/threads';
import type { ReviewSession } from '../src/session-io';

const BASE = 'a'.repeat(40);
const APPLIED = 'b'.repeat(40);

const allowAll: ThreadDecider = () => true;

/**
 * Build a session with the given items.
 *
 * @param items - Review items of the session.
 * @param summary - Optional session summary.
 * @param from - Optional person whose transcribed feedback the session holds.
 * @returns A schema-valid review session.
 */
function session(
  items: ReviewSession['items'],
  summary?: string,
  from?: string,
): ReviewSession {
  const value: ReviewSession = {
    schema: 'opendraft/review@1',
    base: BASE,
    items,
  };
  if (summary !== undefined) value.summary = summary;
  if (from !== undefined) value.from = from;
  return value;
}

/**
 * Fold sessions into threads for rendering.
 *
 * @param sessions - Session files of the manuscript.
 * @returns Threads in fold order.
 */
function threadsOf(sessions: readonly FoldSession[]) {
  return foldThreads(sessions, allowAll).threads;
}

/**
 * Render the response export for some session files.
 *
 * @param sessions - Session files of the manuscript.
 * @param blockOrder - Manuscript block paths in reading order.
 * @param evidenceHref - Optional resolver for evidence links.
 * @returns The rendered markdown.
 */
function render(
  sessions: readonly FoldSession[],
  blockOrder: readonly string[] = [],
  evidenceHref?: ResponseExportInput['evidenceHref'],
): string {
  return renderResponse({
    threads: threadsOf(sessions),
    sessions,
    blockOrder,
    evidenceHref,
  });
}

/**
 * Build the ordering fixture: general, block and text points out of order.
 *
 * @returns Sessions with the ordering items of one reviewer.
 */
function orderingSessions(): FoldSession[] {
  return [
    {
      path: 'manuscripts/x/_review/20260101-000000-budi.yml',
      session: session([
        { id: 'budi-4', comment: 'General note', at: '2026-01-01T09:00:00Z' },
        { id: 'budi-3', file: 'blocks/_b.qmd', start: 5, end: 6, exact: 'B', comment: 'B text', at: '2026-01-01T09:01:00Z' },
        { id: 'budi-2', file: 'blocks/_a.qmd', comment: 'A block', at: '2026-01-01T09:02:00Z' },
        { id: 'budi-1', file: 'blocks/_a.qmd', start: 10, end: 11, exact: 'A', comment: 'A text', at: '2026-01-01T09:03:00Z' },
      ]),
    },
  ];
}

/**
 * Build the detail fixture: a suggestion with a reply and an acceptance.
 *
 * @returns Sessions with the detailed thread of one reviewer.
 */
function detailSessions(): FoldSession[] {
  return [
    {
      path: 'manuscripts/x/_review/20260101-000000-budi.yml',
      session: session([
        { id: 'budi-1', file: 'blocks/_intro.qmd', start: 2, end: 3, exact: 'B', comment: 'Please fix this.', replace: 'X', at: '2026-01-01T09:00:00Z' },
        { re: 'budi-1', comment: 'Agreed.', at: '2026-01-01T10:00:00Z' },
        { re: 'budi-1', decision: 'accepted', commit: APPLIED, at: '2026-01-01T11:00:00Z' },
      ]),
    },
  ];
}

describe('renderResponse reviewer grouping', () => {
  it('groups points under one heading per reviewer and prints their session summary', () => {
    const sessions: FoldSession[] = [
      {
        path: 'manuscripts/x/_review/20260101-000000-zara.yml',
        session: session(
          [{ id: 'zara-1', comment: 'Looks good', at: '2026-01-01T09:00:00Z' }],
          'Overall a strong draft.',
        ),
      },
      {
        path: 'manuscripts/x/_review/20260102-000000-budi.yml',
        session: session(
          [{ id: 'budi-1', comment: 'Please fix', at: '2026-01-02T09:00:00Z' }],
          'Needs more citations.',
        ),
      },
    ];

    const markdown = render(sessions);

    expect(markdown.split('\n')[0]).toBe('# Response to reviewers');
    expect(markdown).toContain('## budi');
    expect(markdown).toContain('## zara');
    expect(markdown.indexOf('## budi')).toBeLessThan(
      markdown.indexOf('## zara'),
    );

    const budiSection = markdown.slice(markdown.indexOf('## budi'));
    const zaraSection = markdown.slice(markdown.indexOf('## zara'));
    const citationsAt = budiSection.indexOf('Needs more citations.');
    expect(citationsAt).toBeGreaterThan(budiSection.indexOf('## budi'));
    expect(citationsAt).toBeLessThan(budiSection.indexOf('Please fix'));
    expect(zaraSection).toContain('Overall a strong draft.');
    expect(zaraSection).toContain('Looks good');
  });
});

describe('renderResponse point ordering', () => {
  it('numbers text points in manuscript order, then block points, with manuscript points last', () => {
    const sessions = orderingSessions();
    const markdown = render(sessions, ['blocks/_a.qmd', 'blocks/_b.qmd']);

    expect(markdown).toContain('1. blocks/_a.qmd');
    expect(markdown).toContain('2. blocks/_a.qmd');
    expect(markdown).toContain('3. blocks/_b.qmd');
    expect(markdown).toContain('4. General');
    expect(markdown.indexOf('A text')).toBeLessThan(
      markdown.indexOf('A block'),
    );
    expect(markdown.indexOf('A block')).toBeLessThan(
      markdown.indexOf('B text'),
    );
    expect(markdown.indexOf('B text')).toBeLessThan(
      markdown.indexOf('General note'),
    );
  });
});

describe('renderResponse point detail', () => {
  it('prints the quote, suggested change, replies and the accepted short sha', () => {
    const sessions = detailSessions();
    const markdown = render(sessions, ['blocks/_intro.qmd']);

    expect(markdown).toContain('   > B');
    expect(markdown).toContain('\n   Comment: Please fix this.');
    expect(markdown).toContain('\n   Suggested change: ~~B~~ -> X');
    expect(markdown).toContain('\n   - budi: Agreed.');
    expect(markdown).toContain('\n   Decision: Accepted, changed in bbbbbbb');
    expect(markdown).toContain('1. blocks/_intro.qmd');
  });
});

function collapsedSessions(count: number): FoldSession[] {
  const items: ReviewSession['items'] = Array.from({ length: count }, (_, i) => {
    const id = `budi-${i + 1}`;
    const at = `2026-01-01T09:0${i + 1}:00Z`;
    return [
      { id, replace: 'B', at },
      { re: id, decision: 'accepted' as const, commit: APPLIED, at },
    ];
  }).flat();
  return [
    {
      path: 'manuscripts/x/_review/20260101-000000-budi.yml',
      session: session(items),
    },
  ];
}

describe('renderResponse collapsed accepted suggestions', () => {
  it('summarizes accepted suggestions without replies instead of numbering them', () => {
    const sessions = collapsedSessions(3);
    const markdown = render(sessions);
    expect(markdown).toContain('Accepted 3 editorial suggestions.');
    expect(markdown).not.toMatch(/\d+\./);
    expect(collapsedAcceptedLine(1)).toBe('Accepted 1 editorial suggestion.');
  });
});

describe('renderResponse addressed decisions', () => {
  it('prints the short sha of an addressed thread', () => {
    const commit = `abc1234${'0'.repeat(33)}`;
    const at = '2026-01-01T09:00:00Z';
    const sessions: FoldSession[] = [
      {
        path: 'manuscripts/x/_review/20260101-000000-budi.yml',
        session: session([
          { id: 'budi-1', replace: 'B', comment: 'Fix.', at },
          { re: 'budi-1', decision: 'addressed', commit, at },
        ]),
      },
    ];
    const markdown = render(sessions);
    expect(markdown).toContain('Decision: Addressed, changed in abc1234');
  });
});

describe('renderResponse transcribed reviewers', () => {
  it('renders threads and summaries of a transcribed session under the from heading', () => {
    const sessions: FoldSession[] = [
      {
        path: 'manuscripts/x/_review/20260102-000000-budi.yml',
        session: session(
          [
            { id: 'budi-1', comment: 'Please add a limitations section.', at: '2026-01-02T09:00:00Z' },
          ],
          'Feedback transcribed from email.',
          'Dr. Sari',
        ),
      },
    ];

    const markdown = render(sessions);

    const heading = '## Dr. Sari (via budi)';
    expect(markdown).toContain(heading);
    expect(markdown).not.toContain('## budi');
    const section = markdown.slice(markdown.indexOf(heading));
    const summaryAt = section.indexOf('Feedback transcribed from email.');
    expect(summaryAt).toBeGreaterThan(section.indexOf(heading));
    expect(summaryAt).toBeLessThan(
      section.indexOf('Please add a limitations'),
    );
  });
});

describe('renderResponse evidence links', () => {
  it('adds an Evidence line to resolved points only', () => {
    const at = '2026-01-01T09:00:00Z';
    const sessions: FoldSession[] = [
      {
        path: 'manuscripts/x/_review/20260101-000000-budi.yml',
        session: session([
          { id: 'budi-1', comment: 'Still open.', at },
          { id: 'budi-2', comment: 'Please fix.', at },
          { re: 'budi-2', decision: 'resolved', at },
        ]),
      },
    ];

    const markdown = render(sessions, [], () => (
      'https://example.org/evidence/1'
    ));

    expect(markdown).toContain('\n   Evidence: https://example.org/evidence/1');
    expect(markdown.match(/Evidence:/g)).toHaveLength(1);
    const openPoint = markdown.slice(
      markdown.indexOf('1. General'),
      markdown.indexOf('2. General'),
    );
    expect(openPoint).not.toContain('Evidence:');
  });
});
