import { describe, expect, it } from 'vitest';

import { formatUtcTimestamp } from '../src/timestamp';

describe('formatUtcTimestamp', () => {
  it('formats a UTC instant as YYYYMMDD-HHmmss', () => {
    expect(formatUtcTimestamp(new Date('2026-11-27T10:15:00Z'))).toBe(
      '20261127-101500',
    );
  });

  it('uses UTC fields rather than local time', () => {
    // 2026-01-01T00:30:00+02:00 is 2025-12-31T22:30:00Z.
    expect(formatUtcTimestamp(new Date('2026-01-01T00:30:00+02:00'))).toBe(
      '20251231-223000',
    );
  });
});
