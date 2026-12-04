import { describe, expect, it } from 'vitest';
import { applySelection, defaultExportSelection } from '../src/export-selection';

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
