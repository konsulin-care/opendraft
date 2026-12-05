import type { ProjectSource } from '@opendraft/workspace';
import { describe, expect, it } from 'vitest';

import { LOCAL_HANDLE, ZERO_SHA, resolveReviewIdentity } from './review-identity';

/** Commit sha a GitHub project was last synced with. */
const SYNCED_SHA = 'b'.repeat(40);

/** Local project source. */
const LOCAL: ProjectSource = { kind: 'local' };

/** GitHub project source synced with {@link SYNCED_SHA}. */
const GITHUB: ProjectSource = {
  kind: 'github',
  owner: 'budi',
  repo: 'draft',
  branch: 'main',
  upstream: { owner: 'octocat', repo: 'paper', defaultBranch: 'main' },
  private: false,
  pushed: true,
  syncedSha: SYNCED_SHA,
  digest: {},
  pullNumber: null,
};

describe('resolveReviewIdentity on a local project', () => {
  it('resolves an anonymous local author to _local with push and zero base', () => {
    const identity = resolveReviewIdentity({
      source: LOCAL,
      session: null,
      permissions: null,
    });
    expect(identity).toEqual({
      login: LOCAL_HANDLE,
      canPush: true,
      base: ZERO_SHA,
    });
    expect(ZERO_SHA).toBe('0'.repeat(40));
  });

  it('resolves a signed-in local author to their login with push and zero base', () => {
    const identity = resolveReviewIdentity({
      source: LOCAL,
      session: { login: 'budi' },
      permissions: null,
    });
    expect(identity).toEqual({
      login: 'budi',
      canPush: true,
      base: ZERO_SHA,
    });
  });
});

describe('resolveReviewIdentity on a GitHub project', () => {
  it('resolves a GitHub project from the session, permissions and synced sha', () => {
    const identity = resolveReviewIdentity({
      source: GITHUB,
      session: { login: 'budi' },
      permissions: { push: true },
    });
    expect(identity).toEqual({
      login: 'budi',
      canPush: true,
      base: SYNCED_SHA,
    });
  });

  it('resolves a GitHub project without push access to canPush false', () => {
    const identity = resolveReviewIdentity({
      source: GITHUB,
      session: { login: 'budi' },
      permissions: { push: false },
    });
    expect(identity).toEqual({
      login: 'budi',
      canPush: false,
      base: SYNCED_SHA,
    });
  });
});
