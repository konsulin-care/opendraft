import { describe, expect, it } from 'vitest';

import {
  applySelection,
  defaultExportSelection,
  roundExportSelection,
} from '../src/export-selection';
import { foldRounds } from '../src/rounds';
import type { FoldSession } from '../src/threads';

const sessions = [
  { path: 'manuscripts/a/_review/20260101-100000-budi.yml', timestamp: '20260101-100000' },
  { path: 'manuscripts/a/_review/20260102-100000-sari.yml', timestamp: '20260102-100000' },
  { path: 'manuscripts/a/_review/20260103-100000-budi.yml', timestamp: '20260103-100000' },
];

describe('defaultExportSelection', () => {
  it('returns all sessions when there was no previous export', () => {
    expect(defaultExportSelection(sessions, null)).toEqual(sessions.map((s) => s.path));
  });

  it('returns only sessions newer than the last export', () => {
    const lastExportAt = new Date('2026-01-02T10:00:00Z');
    expect(defaultExportSelection(sessions, lastExportAt)).toEqual([
      'manuscripts/a/_review/20260103-100000-budi.yml',
    ]);
  });

  it('treats a session exactly at the last export time as already exported', () => {
    const lastExportAt = new Date('2026-01-02T10:00:00Z');
    expect(defaultExportSelection(sessions, lastExportAt)).not.toContain(
      'manuscripts/a/_review/20260102-100000-sari.yml',
    );
  });

  it('accepts Date timestamps on the session entries', () => {
    const dated = [
      { path: 'manuscripts/a/_review/20260101-100000-budi.yml', timestamp: new Date('2026-01-01T10:00:00Z') },
      { path: 'manuscripts/a/_review/20260105-100000-budi.yml', timestamp: new Date('2026-01-05T10:00:00Z') },
    ];
    expect(defaultExportSelection(dated, new Date('2026-01-03T00:00:00Z'))).toEqual([
      'manuscripts/a/_review/20260105-100000-budi.yml',
    ]);
  });

  it('returns an empty list when nothing is new', () => {
    expect(defaultExportSelection(sessions, new Date('2026-02-01T00:00:00Z'))).toEqual([]);
  });
});

describe('roundExportSelection', () => {
  it('returns the paths of the sessions in the given round', () => {
    const fold: FoldSession[] = sessions.map((entry, index) => ({
      path: entry.path,
      session: {
        schema: 'opendraft/review@1',
        base: 'a'.repeat(40),
        ...(index === 0 || index === 2 ? { request: { reviewers: ['sari'] } } : {}),
        items: [],
      },
    }));
    const rounds = foldRounds(fold, new Date('2026-01-10T00:00:00Z'));

    expect(roundExportSelection(sessions, rounds[0]!)).toEqual([
      sessions[0]!.path,
      sessions[1]!.path,
    ]);
    expect(roundExportSelection(sessions, rounds[1]!)).toEqual([sessions[2]!.path]);
  });

  it('ignores candidates that are not part of the round', () => {
    const fold: FoldSession[] = [
      {
        path: sessions[1]!.path,
        session: {
          schema: 'opendraft/review@1',
          base: 'a'.repeat(40),
          request: { reviewers: ['sari'] },
          items: [],
        },
      },
    ];
    const rounds = foldRounds(fold, new Date('2026-01-10T00:00:00Z'));

    expect(roundExportSelection(sessions, rounds[0]!)).toEqual([sessions[1]!.path]);
  });
});

describe('applySelection', () => {
  it('keeps exactly the selected sessions', () => {
    const selected = [
      'manuscripts/a/_review/20260101-100000-budi.yml',
      'manuscripts/a/_review/20260103-100000-budi.yml',
    ];
    expect(applySelection(sessions, selected).map((s) => s.path)).toEqual(selected);
  });

  it('returns no sessions for an empty selection', () => {
    expect(applySelection(sessions, [])).toEqual([]);
  });

  it('ignores selected paths that do not match a session', () => {
    expect(
      applySelection(sessions, ['manuscripts/a/_review/20260101-100000-budi.yml', 'nope.yml']),
    ).toEqual([sessions[0]]);
  });
});
