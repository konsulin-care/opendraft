import { webcrypto } from 'node:crypto';
import { describe, it, expect, vi } from 'vitest';
import { renderHook, waitFor, act } from '@testing-library/react';
import { MemoryWorkspace, observeWorkspace } from '@opendraft/workspace';
import type { ProjectSource, WorkspaceAdapter } from '@opendraft/workspace';
import { gitBlobOid } from '@opendraft/git';
import type { ChangeSnapshot } from '../suggest/change-tracker';
import { useChangeTracker } from './use-change-tracker';
import type { ChangeTrackerDeps, TrackedProject } from './use-change-tracker';

vi.stubGlobal('crypto', webcrypto);

const PATH = 'manuscripts/a/blocks/intro.qmd';

function project(forkBase: string, syncedSha: string): TrackedProject {
  const source = {
    kind: 'github', owner: 'o', repo: 'r', branch: 'b',
    upstream: { owner: 'o', repo: 'r', defaultBranch: 'main' },
    private: false, pushed: true, syncedSha, forkBase, digest: {},
  } as unknown as ProjectSource;
  return { id: 'p1', source };
}

function memStorage(): ChangeTrackerDeps['storage'] {
  const m = new Map<string, ChangeSnapshot>();
  return { load: (k) => m.get(k) ?? null, save: (k, s) => void m.set(k, s) };
}

async function setup(trees: Record<string, string>, ws: WorkspaceAdapter, extra: Partial<ChangeTrackerDeps> = {}) {
  const oids: Record<string, Map<string, string>> = {};
  for (const [sha, text] of Object.entries(trees)) oids[sha] = new Map([[PATH, await gitBlobOid(text)]]);
  const deps: ChangeTrackerDeps = {
    loadOids: async (_p, sha) => oids[sha],
    isCommittable: () => true,
    storage: memStorage(),
    ...extra,
  };
  return deps;
}

describe('useChangeTracker', () => {
  it('sinceBase is false at base and true after a committable write', async () => {
    const ws = observeWorkspace(new MemoryWorkspace());
    await ws.writeFile(PATH, 'hello');
    const deps = await setup({ base: 'hello', sync: 'hello' }, ws);
    const p = project('base', 'sync');
    const { result } = renderHook(() => useChangeTracker({ project: p, workspace: ws, deps }));
    await waitFor(() => expect(result.current.sinceBase).toBe(false));
    await act(async () => {
      await ws.writeFile(PATH, 'changed');
    });
    await waitFor(() => expect(result.current.sinceBase).toBe(true));
    expect(result.current.changedPaths).toEqual([PATH]);
  });

  it('sinceSync differs from sinceBase', async () => {
    const ws = observeWorkspace(new MemoryWorkspace());
    await ws.writeFile(PATH, 'edited');
    const deps = await setup({ base: 'orig', sync: 'edited' }, ws);
    const p = project('base', 'sync');
    const { result } = renderHook(() => useChangeTracker({ project: p, workspace: ws, deps }));
    await waitFor(() => expect(result.current.sinceSync).toBe(false));
    expect(result.current.sinceBase).toBe(true);
  });

  it('sinceBase stays null when the rescan times out', async () => {
    const ws = new MemoryWorkspace();
    await ws.writeFile(PATH, 'x');
    const slow: WorkspaceAdapter = Object.assign(Object.create(ws) as WorkspaceAdapter, {
      readFile: () => new Promise<string | null>(() => undefined),
      listAll: () => ws.listAll(),
    });
    const deps = await setup({ base: 'x', sync: 'x' }, slow, { timeoutMs: 20 });
    const p = project('base', 'sync');
    const { result } = renderHook(() => useChangeTracker({ project: p, workspace: slow, deps }));
    await new Promise((r) => setTimeout(r, 80));
    expect(result.current.sinceBase).toBeNull();
  });
});
