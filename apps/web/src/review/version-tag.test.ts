// @vitest-environment node
import { describe, it, expect } from 'vitest';
import { latestVersion, nextVersion } from './version-tag';

const TAGS = ['v1.9.0', 'v1.10.0'];

describe('nextVersion', () => {
  it('bumps minor from the numerically highest tag', () => {
    expect(nextVersion(TAGS, 'minor')).toBe('v1.11.0');
  });

  it('bumps major from the numerically highest tag', () => {
    expect(nextVersion(TAGS, 'major')).toBe('v2.0.0');
  });

  it('bumps patch from the numerically highest tag', () => {
    expect(nextVersion(TAGS, 'patch')).toBe('v1.10.1');
  });

  it('starts at v1.0.0 when no tag matches vX.Y.Z', () => {
    expect(nextVersion([], 'minor')).toBe('v1.0.0');
    expect(nextVersion(['release-1', 'v1.2.0-rc.1'], 'major')).toBe('v1.0.0');
  });
});

describe('latestVersion', () => {
  it('returns the highest tag or null', () => {
    expect(latestVersion(TAGS)).toBe('v1.10.0');
    expect(latestVersion([])).toBeNull();
  });

  it('ignores pre-releases and non-semver tags', () => {
    expect(latestVersion(['v1.2.0-rc.1', 'release-1', 'v1.1.4'])).toBe('v1.1.4');
    expect(latestVersion(['v1.2.0-rc.1', 'release-1'])).toBeNull();
  });
});
