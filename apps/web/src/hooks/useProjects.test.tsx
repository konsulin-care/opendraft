import 'fake-indexeddb/auto';
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { renderHook, act, waitFor } from '@testing-library/react';
import type { ProjectSourceGitHub } from '@opendraft/workspace';
import { workspaceManager } from '@opendraft/workspace';
import { useProjects, projectRegistry, ACTIVE_PROJECT_KEY } from './useProjects';
import type { UseProjectsResult } from './useProjects';

vi.mock('../github/bff-client', () => ({
  getSessionState: vi.fn(async () => ({ session: null, loginEnabled: true })),
}));

import { getSessionState } from '../github/bff-client';

// @vitest-environment jsdom

/**
 * Build a private GitHub project source for the purge boot case.
 *
 * @returns A GitHub source whose upstream repository is private.
 */
function privateGitHubSource(): ProjectSourceGitHub {
  return {
    kind: 'github',
    owner: 'octocat',
    repo: 'draft',
    branch: 'opendraft/octocat/20260102-030405',
    upstream: { owner: 'octocat', repo: 'draft', defaultBranch: 'main' },
    private: true,
    pushed: false,
    syncedSha: 'aaa111',
    digest: {},
    pullNumber: null,
  };
}

/**
 * Reset the shared registry to an empty state: remove every project
 * (which also destroys its workspace database) and clear localStorage,
 * so each test boots the hook against a fresh, empty IndexedDB.
 */
async function resetRegistry(): Promise<void> {
  for (const record of await projectRegistry.list()) {
    await projectRegistry.remove(record.id);
  }
  localStorage.clear();
}

/**
 * Render {@link useProjects} and wait for the registry boot to finish.
 *
 * @returns The renderHook result, with loading already false.
 */
async function bootProjects() {
  const rendered = renderHook(() => useProjects());
  await waitFor(() => expect(rendered.result.current.loading).toBe(false), { timeout: 10000 });
  return rendered;
}

/**
 * Assert that a project's workspace database holds the scaffolded files
 * for its manuscript.
 *
 * @param projectId - Id of the project whose workspace is inspected.
 * @param manuscriptId - Manuscript id the project was scaffolded with.
 */
async function expectScaffolded(projectId: string, manuscriptId: string): Promise<void> {
  const ws = await workspaceManager.get(projectId);
  try {
    expect(await ws.readFile('opendraft.yml')).not.toBeNull();
    expect(await ws.readFile(`manuscripts/${manuscriptId}/article.qmd`)).not.toBeNull();
    expect(await ws.readFile('manuscripts/references.bib')).not.toBeNull();
  } finally {
    workspaceManager.release(projectId);
  }
}

beforeEach(async () => {
  vi.mocked(getSessionState).mockResolvedValue({ session: null, loginEnabled: true });
  await resetRegistry();
});

describe('useProjects boot', () => {
  it('auto-creates and scaffolds one "Untitled project" on an empty registry', async () => {
    const { result } = await bootProjects();

    expect(result.current.active?.name).toBe('Untitled project');
    expect(localStorage.getItem(ACTIVE_PROJECT_KEY)).toBe(result.current.active?.id);

    const records = await projectRegistry.list();
    expect(records).toHaveLength(1);
    expect(records[0].name).toBe('Untitled project');

    const dbNames = (await indexedDB.databases()).map((db) => db.name);
    expect(dbNames).toContain('od-registry');
    expect(dbNames).toContain(`od-ws-${records[0].id}`);

    const ws = result.current.workspace;
    expect(ws).not.toBeNull();
    expect(await ws!.readFile('opendraft.yml')).not.toBeNull();
    expect(await ws!.readFile('manuscripts/untitled-project/article.qmd')).not.toBeNull();
  });

  it('purges a stored private GitHub project when the session state reports no session', async () => {
    const privateProject = await projectRegistry.create('Private draft', privateGitHubSource());
    localStorage.setItem(ACTIVE_PROJECT_KEY, privateProject.id);

    const { result } = await bootProjects();

    expect(result.current.projects.map((project) => project.id)).not.toContain(privateProject.id);
    expect(await projectRegistry.get(privateProject.id)).toBeUndefined();
    expect(result.current.active?.name).toBe('Untitled project');
  });
});

/** Resolver of one stubbed workspace connection. */
type WorkspaceResolver = (ws: Awaited<ReturnType<typeof workspaceManager.get>>) => void;

/**
 * Boot the hook and create a second project, so a switch has two targets.
 *
 * @returns The rendered hook plus the ids of the first and the active second project.
 */
async function bootTwoProjects() {
  const rendered = await bootProjects();
  const firstId = rendered.result.current.active!.id;
  await act(async () => {
    await rendered.result.current.create('Second', 'second');
  });
  return { result: rendered.result, firstId, secondId: rendered.result.current.active!.id };
}

/**
 * Stub `workspaceManager.get` for one project id with a promise the test resolves.
 *
 * @param id - Project id whose connection stays pending until the test resolves it.
 * @returns The pending promise, the unstubbed get, a resolver and a restore hook.
 */
function stubPendingGet(id: string) {
  const realGet = workspaceManager.get.bind(workspaceManager);
  let resolvePending: WorkspaceResolver = () => undefined;
  const pending = new Promise<Awaited<ReturnType<typeof workspaceManager.get>>>((resolve) => {
    resolvePending = resolve;
  });
  const spy = vi
    .spyOn(workspaceManager, 'get')
    .mockImplementation((called: string) => (called === id ? pending : realGet(called)));
  return {
    pending,
    realGet,
    resolve: (ws: Awaited<ReturnType<typeof workspaceManager.get>>): void => resolvePending(ws),
    restore: (): void => spy.mockRestore(),
  };
}

/**
 * Switch the active project and wait for the switch's state updates to flush.
 *
 * @param result - Rendered hook result of {@link useProjects}.
 * @param id - Project id to make active.
 */
async function switchProject(
  result: { current: UseProjectsResult },
  id: string,
): Promise<void> {
  await act(async () => {
    await result.current.switchTo(id);
  });
}

/**
 * Resolve a stubbed workspace connection and wait for it to settle.
 *
 * @param stub - Stub created by {@link stubPendingGet}.
 * @param id - Project id the stub was installed for.
 */
async function resolveStub(stub: ReturnType<typeof stubPendingGet>, id: string): Promise<void> {
  await act(async () => {
    stub.resolve(await stub.realGet(id));
    await stub.pending;
  });
}

describe('useProjects workspace exposure', () => {
  it('exposes no workspace while a switch is in flight', async () => {
    const { result, firstId } = await bootTwoProjects();
    const stub = stubPendingGet(firstId);
    try {
      await switchProject(result, firstId);
      expect(result.current.workspace).toBeNull();

      await resolveStub(stub, firstId);
      await waitFor(() => expect(result.current.workspace).not.toBeNull());
      expect(await result.current.workspace!.readFile('manuscripts/untitled-project/article.qmd'))
        .not.toBeNull();
    } finally {
      stub.restore();
    }
  });

  it('releases a workspace that resolves after the active project changed', async () => {
    const { result, firstId, secondId } = await bootTwoProjects();
    const stub = stubPendingGet(firstId);
    const releaseSpy = vi.spyOn(workspaceManager, 'release');
    try {
      await switchProject(result, firstId);
      expect(result.current.workspace).toBeNull();

      await switchProject(result, secondId);
      await waitFor(() => expect(result.current.workspace).not.toBeNull());

      await resolveStub(stub, firstId);
      expect(result.current.workspace).not.toBeNull();
      expect(await result.current.workspace!.readFile('manuscripts/second/article.qmd'))
        .not.toBeNull();
      expect(releaseSpy.mock.calls.filter(([id]) => id === firstId)).toHaveLength(1);
    } finally {
      stub.restore();
      releaseSpy.mockRestore();
    }
  });
});

describe('useProjects mutations', () => {
  it('create() registers a project, scaffolds its workspace, and switches to it', async () => {
    const { result } = await bootProjects();

    let created: Awaited<ReturnType<typeof result.current.create>>;
    await act(async () => {
      created = await result.current.create('My Paper', 'my-paper');
    });

    expect(created!.name).toBe('My Paper');
    expect(result.current.active?.id).toBe(created!.id);
    expect(result.current.projects[0].id).toBe(created!.id);

    await expectScaffolded(created!.id, 'my-paper');
  });

  it('removing the active project switches to the next most recent project', async () => {
    const { result } = await bootProjects();
    const firstId = result.current.active!.id;

    await act(async () => {
      await result.current.create('Second', 'second');
    });
    expect(result.current.active!.name).toBe('Second');

    await act(async () => {
      await result.current.remove(result.current.active!.id);
    });

    expect(result.current.active!.name).toBe('Untitled project');
    expect(result.current.active!.id).toBe(firstId);
  });

  it('removing the last project auto-creates a fresh one', async () => {
    const { result } = await bootProjects();
    const firstId = result.current.active!.id;

    await act(async () => {
      await result.current.remove(firstId);
    });

    expect(result.current.active!.name).toBe('Untitled project');
    expect(result.current.active!.id).not.toBe(firstId);
    expect(await projectRegistry.list()).toHaveLength(1);
  });
});

describe('useProjects reload', () => {
  it('re-reads the active record after an external setSource without touching lastOpenedAt', async () => {
    const { result } = await bootProjects();
    const active = result.current.active!;
    const updated: ProjectSourceGitHub = {
      kind: 'github',
      owner: 'octocat',
      repo: 'draft',
      branch: 'od-octocat/paper',
      upstream: { owner: 'konsulin-care', repo: 'draft', defaultBranch: 'main' },
      private: false,
      pushed: true,
      syncedSha: 'sha-1',
      digest: {},
      pullNumber: null,
    };
    await projectRegistry.setSource(active.id, updated);

    await act(async () => {
      await result.current.reload();
    });

    expect(result.current.active?.source).toEqual(updated);
    expect(result.current.projects[0].source).toEqual(updated);
    expect(result.current.active?.lastOpenedAt).toBe(active.lastOpenedAt);
  });
});
