import { describe, expect, it } from 'vitest';

import {
  newItemId,
  parseSessionFileName,
  sessionFilePath,
} from '../src/session-file';

describe('sessionFilePath', () => {
  it('builds <dir>/_review/<timestamp>-<login>.yml', () => {
    expect(
      sessionFilePath(
        'manuscripts/paper',
        new Date('2026-11-27T10:15:00Z'),
        'budi',
      ),
    ).toBe('manuscripts/paper/_review/20261127-101500-budi.yml');
  });

  it('does not emit double slashes for a trailing directory separator', () => {
    expect(
      sessionFilePath(
        'manuscripts/paper/',
        new Date('2026-11-27T10:15:00Z'),
        'budi',
      ),
    ).toBe('manuscripts/paper/_review/20261127-101500-budi.yml');
  });
});

describe('parseSessionFileName', () => {
  it('extracts timestamp and login from a session path', () => {
    expect(
      parseSessionFileName(
        'manuscripts/paper/_review/20261127-101500-ada-l.yml',
      ),
    ).toEqual({ timestamp: '20261127-101500', login: 'ada-l' });
  });

  it('accepts a bare file name', () => {
    expect(parseSessionFileName('20261127-101500-budi.yml')).toEqual({
      timestamp: '20261127-101500',
      login: 'budi',
    });
  });

  it('returns null for files that are not session files', () => {
    expect(parseSessionFileName('notes.yml')).toBeNull();
    expect(parseSessionFileName('_review/20261127-101500.yml')).toBeNull();
  });
});

describe('newItemId', () => {
  it('returns <login>- followed by four base36 characters', () => {
    const id = newItemId('budi', () => 0.5);
    expect(id.startsWith('budi-')).toBe(true);
    expect(id.slice('budi-'.length)).toMatch(/^[0-9a-z]{4}$/);
  });

  it('regenerates until the id is unused', () => {
    const values = [0, 0, 0.5];
    let index = 0;
    const rng = (): number => values[index++] ?? 0.75;
    const first = newItemId('budi', () => 0);
    const taken = new Set([first]);
    const id = newItemId('budi', rng, taken);
    expect(id).not.toBe(first);
    expect(id).toMatch(/^budi-[0-9a-z]{4}$/);
  });
});
