// @vitest-environment jsdom
/**
 * Review identity hook tests: local projects push and start from the zero sha,
 * GitHub projects load the viewer's upstream push permission and start from
 * the synced commit.
 */
import { describe, expect, it, vi } from 'vitest';
import { renderHook, waitFor } from '@testing-library/react';
import type { ProjectSource, ProjectSourceGitHub } from '@opendraft/workspace';
import type { BffSession, RepoPermissions } from '../github/bff-client';
import { LOCAL_HANDLE, ZERO_SHA } from '../review/review-identity';
import { useReviewIdentity } from './use-review-identity';

const SESSION: BffSession = {
  login: 'octocat',
  id: 1,
  name: 'The Octocat',
  expiresAt: '2030-01-01T00:00:00Z',
};

const LOCAL: ProjectSource = { kind: 'local' };

const GITHUB: ProjectSourceGitHub = {
  kind: 'github',
  owner: 'octocat',
  repo: 'draft',
  branch: 'main',
  upstream: { owner: 'acme', repo: 'paper', defaultBranch: 'main' },
  private: false,
  pushed: true,
  syncedSha: 'abc123',
  digest: {},
  pullNumber: null,
};

/**
 * Build repository permissions with a chosen push flag.
 *
 * @param push - Whether the viewer may push.
 * @returns Complete repository permissions.
 */
function permissions(push: boolean): RepoPermissions {
  return { push, installed: true, defaultBranch: 'main' };
}

describe('useReviewIdentity', () => {
  it('returns canPush true for a GitHub project when upstream permissions grant push', async () => {
    const getPermissions = vi.fn(async () => permissions(true));
    const { result } = renderHook(() =>
      useReviewIdentity({ source: GITHUB, session: SESSION, getPermissions }),
    );

    await waitFor(() => expect(result.current.canPush).toBe(true));
    expect(getPermissions).toHaveBeenCalledWith('acme', 'paper');
    expect(result.current.login).toBe('octocat');
    expect(result.current.base).toBe('abc123');
  });

  it('returns canPush false for a GitHub project when upstream permissions lack push', async () => {
    const getPermissions = vi.fn(async () => permissions(false));
    const { result } = renderHook(() =>
      useReviewIdentity({ source: GITHUB, session: SESSION, getPermissions }),
    );

    await waitFor(() => expect(getPermissions).toHaveBeenCalled());
    expect(result.current.canPush).toBe(false);
    expect(result.current.base).toBe('abc123');
  });

  it('always pushes on a local project without loading permissions', () => {
    const getPermissions = vi.fn(async () => permissions(false));
    const { result } = renderHook(() =>
      useReviewIdentity({ source: LOCAL, session: SESSION, getPermissions }),
    );

    expect(result.current).toEqual({ login: 'octocat', canPush: true, base: ZERO_SHA });
    expect(getPermissions).not.toHaveBeenCalled();
  });

  it('uses the reserved handle and no push for an anonymous GitHub viewer', () => {
    const getPermissions = vi.fn(async () => permissions(true));
    const { result } = renderHook(() =>
      useReviewIdentity({ source: GITHUB, session: null, getPermissions }),
    );

    expect(result.current).toEqual({ login: LOCAL_HANDLE, canPush: false, base: 'abc123' });
    expect(getPermissions).not.toHaveBeenCalled();
  });
});
