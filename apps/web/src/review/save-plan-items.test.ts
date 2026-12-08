import { checkSession, parseSession } from '@opendraft/review';
import type { Thread } from '@opendraft/review';
import { describe, expect, it } from 'vitest';

import { planReviewSave } from './save-plan';
import type { CurrentAnchor, PlanReviewSaveInput } from './save-plan';

/** Fixed clock used by every fixture. */
const NOW = new Date('2026-11-27T10:15:00Z');

/** Base commit SHA shared by fixtures. */
const BASE = 'a'.repeat(40);

/** Manuscript-relative file the fixtures anchor into. */
const FILE = 'blocks/_intro.qmd';

/** Build a comment thread over the intro block. */
function comment(id: string): Thread {
  return {
    id,
    author: 'budi',
    kind: 'comment',
    file: FILE,
    comment: 'Nice',
    base: BASE,
    at: '2026-11-27T10:00:00Z',
    state: 'open',
    replies: [],
  };
}

/** Assemble the planner input for the response fixtures. */
function makeInput(): PlanReviewSaveInput {
  return {
    draft: {
      items: [],
      replies: [{ re: 'budi-cccc', id: 'budi-r001', comment: 'Thanks' }],
      decisions: [],
      revisions: [{ targetId: 'budi-cccc', revise: { comment: 'Edited note' } }],
      retractions: [{ targetId: 'budi-cccc' }],
    },
    threads: [comment('budi-cccc')],
    files: new Map([[FILE, 'Hello brave world\n']]),
    anchors: new Map<string, CurrentAnchor>([['budi-cccc', { file: FILE }]]),
    manuscriptDir: 'manuscripts/paper',
    login: 'budi',
    base: BASE,
    now: NOW,
    takenIds: new Set<string>(),
    random: () => 0,
  };
}

describe('planReviewSave draft responses', () => {
  it('emits draft reply ids, revise responses and retract responses', () => {
    const result = planReviewSave(makeInput());
    expect(result.ok).toBe(true);
    if (!result.ok) return;

    const written = result.sessionFor(null);
    const parsed = parseSession(written.content);
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;

    expect(parsed.session.items).toContainEqual({
      re: 'budi-cccc',
      id: 'budi-r001',
      comment: 'Thanks',
      at: '2026-11-27T10:15:00Z',
    });
    expect(parsed.session.items).toContainEqual({
      re: 'budi-cccc',
      revise: { comment: 'Edited note' },
      at: '2026-11-27T10:15:00Z',
    });
    expect(parsed.session.items).toContainEqual({
      re: 'budi-cccc',
      decision: 'retracted',
      at: '2026-11-27T10:15:00Z',
    });
  });

  it('produces a session with revise and retract responses that passes checkSession', () => {
    const result = planReviewSave(makeInput());
    expect(result.ok).toBe(true);
    if (!result.ok) return;

    const written = result.sessionFor(null);
    const parsed = parseSession(written.content);
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;

    expect(checkSession(written.path, parsed.session)).toEqual([]);
  });
});
