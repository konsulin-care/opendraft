/**
 * Reader state hook: a compare route loads the head at its compare ref, and a
 * changed compare spec reruns the load (no `since`/`review` query fields).
 */

import { describe, expect, it, vi } from 'vitest';
import { renderHook, waitFor } from '@testing-library/react';
import { MemoryWorkspace } from '@opendraft/workspace';
import type { LoadedRepo } from './load-repo';
import type { ReaderRoute } from './route';
import { useReaderState } from './use-reader-state';

/** Build a loaded repository over an empty in-memory workspace. */
function makeRepo(sha: string): LoadedRepo {
  return {
    sha,
    workspace: new MemoryWorkspace(),
    isOpenDraft: false,
    manuscripts: [],
  };
}

/** Build injected reader dependencies with inert defaults and spy hooks. */
function makeDeps(overrides: Record<string, unknown> = {}) {
  return {
    loadRepo: vi.fn(async (route: ReaderRoute) => makeRepo(route.ref ?? 'default-sha')),
    getSessionState: vi.fn(async () => ({ session: null, loginEnabled: true })),
    logout: vi.fn(async () => undefined),
    loadProposalContext: vi.fn(async () => ({
      headSha: 'head-sha',
      baseSha: 'base-sha',
      commitShas: new Set<string>(),
    })),
    loadDefaultBranchSessions: vi.fn(async () => ({
      sha: 'main-sha',
      files: new Map<string, string>(),
    })),
    compareRefs: vi.fn(async () => ({
      mergeBaseSha: 'base-sha',
      commits: [],
      totalCommits: 0,
      files: [],
    })),
    ...overrides,
  };
}

const PLAIN_ROUTE: ReaderRoute = { owner: 'konsulin-care', repo: 'citizen-science' };

describe('useReaderState', () => {
  it('loads a compare route at its head ref and compare metadata', async () => {
    const deps = makeDeps();
    const route: ReaderRoute = {
      ...PLAIN_ROUTE,
      compare: { base: 'main', head: 'feature/x' },
    };

    const { result } = renderHook(() => useReaderState(route, deps));

    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(result.current.repo?.sha).toBe('feature/x');
    expect(deps.compareRefs).toHaveBeenCalledWith(
      'konsulin-care',
      'citizen-science',
      'main',
      'feature/x',
    );
  });

  it('reloads when the compare spec changes', async () => {
    const deps = makeDeps();
    const route: ReaderRoute = {
      ...PLAIN_ROUTE,
      compare: { base: 'main', head: 'feature/x' },
    };

    const { result, rerender } = renderHook(
      ({ current }: { current: ReaderRoute }) => useReaderState(current, deps),
      { initialProps: { current: route } },
    );

    await waitFor(() => expect(result.current.repo?.sha).toBe('feature/x'));
    rerender({ current: { ...route, compare: { base: 'main', head: 'feature/y' } } });

    await waitFor(() => expect(result.current.repo?.sha).toBe('feature/y'));
    expect(deps.compareRefs).toHaveBeenCalledWith(
      'konsulin-care',
      'citizen-science',
      'main',
      'feature/y',
    );
  });
});
