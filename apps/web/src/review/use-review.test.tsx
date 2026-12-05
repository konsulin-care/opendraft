import { act, renderHook, waitFor } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { serializeSession } from '@opendraft/review';
import { MemoryWorkspace } from '@opendraft/workspace';

import { createMemoryDraftStorage } from './draft-store';
import type { ReviewSaveDeps } from './save-review';
import { useReview } from './use-review';

const DIR = 'manuscripts/paper';
const NOW = new Date('2026-11-27T10:15:00Z');
const BASE = 'a'.repeat(40);
const SESSION_PATH = `${DIR}/_review/20261127-100000-sari.yml`;
const SESSION = serializeSession({
  schema: 'opendraft/review@1',
  base: BASE,
  items: [
    {
      id: 'sari-7k2f',
      file: 'blocks/_intro.qmd',
      start: 0,
      end: 5,
      exact: 'Hello',
      comment: 'Consider tightening this sentence.',
      at: '2026-11-27T10:00:00Z',
    },
  ],
});

/** Workspace holding one review session. */
async function workspaceWithSession(): Promise<MemoryWorkspace> {
  const workspace = new MemoryWorkspace();
  await workspace.writeFile(SESSION_PATH, SESSION);
  return workspace;
}

/** Recording save dependencies that write sessions into the workspace. */
function saveDeps(workspace: MemoryWorkspace): {
  deps: ReviewSaveDeps;
  calls: { commits: number; pushes: string[] };
} {
  const calls = { commits: 0, pushes: [] as string[] };
  const pending = new Map<string, string>();
  return {
    calls,
    deps: {
      async readPrevious(path) {
        return workspace.readFile(path);
      },
      async writeFiles(files) {
        for (const [path, content] of files) pending.set(path, content);
      },
      async commit() {
        for (const [path, content] of pending) await workspace.writeFile(path, content);
        pending.clear();
        calls.commits += 1;
        return 'b'.repeat(40);
      },
      async push(ref) {
        calls.pushes.push(ref);
        return 'ok';
      },
      async createReviewBranch() {},
      async openPullRequest() {},
      async clearDraft() {},
    },
  };
}

/** Draft storage that records every key it is asked to write. */
function recordingStorage(): {
  storage: ReturnType<typeof createMemoryDraftStorage>;
  keys: Set<string>;
} {
  const inner = createMemoryDraftStorage();
  const keys = new Set<string>();
  return {
    keys,
    storage: {
      async get(key) {
        return inner.get(key);
      },
      async set(key, value) {
        keys.add(key);
        await inner.set(key, value);
      },
      async delete(key) {
        keys.delete(key);
        await inner.delete(key);
      },
    },
  };
}

describe('useReview loading', () => {
  it('returns threads folded from the manuscript _review files', async () => {
    const workspace = await workspaceWithSession();
    const storage = createMemoryDraftStorage();
    const { result } = renderHook(() =>
      useReview({
        workspace,
        manuscriptDir: DIR,
        login: 'budi',
        canPush: true,
        storage,
        base: BASE,
        now: () => NOW,
      }),
    );

    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(result.current.threads).toHaveLength(1);
    expect(result.current.threads[0]).toMatchObject({
      id: 'sari-7k2f',
      author: 'sari',
      kind: 'comment',
      state: 'open',
    });
    expect(result.current.view.counts).toEqual({ open: 1, total: 1 });
  });
});

describe('useReview staging', () => {
  it('updates the thread state and unsavedCount immediately without committing', async () => {
    const workspace = await workspaceWithSession();
    const storage = createMemoryDraftStorage();
    const { deps, calls } = saveDeps(workspace);
    const { result } = renderHook(() =>
      useReview({
        workspace,
        manuscriptDir: DIR,
        login: 'budi',
        canPush: true,
        storage,
        base: BASE,
        now: () => NOW,
        saveDeps: deps,
      }),
    );
    await waitFor(() => expect(result.current.loading).toBe(false));

    act(() => result.current.stageDecision('sari-7k2f', 'resolved'));

    expect(result.current.threads[0]?.state).toBe('resolved');
    expect(result.current.unsavedCount).toBe(1);
    expect(calls.commits).toBe(0);
    expect(await workspace.readFile(SESSION_PATH)).toBe(SESSION);
  });
});

describe('useReview immediate accept', () => {
  const SUGGESTION_SESSION = serializeSession({
    schema: 'opendraft/review@1',
    base: BASE,
    items: [
      {
        id: 'sari-7k2g',
        file: 'blocks/_intro.qmd',
        start: 0,
        end: 5,
        exact: 'Hello',
        replace: 'Hi',
        at: '2026-11-27T10:00:00Z',
      },
    ],
  });

  it('writes the file, records the decision and bumps the file revision', async () => {
    const workspace = new MemoryWorkspace();
    await workspace.writeFile(SESSION_PATH, SUGGESTION_SESSION);
    await workspace.writeFile(`${DIR}/blocks/_intro.qmd`, 'Hello world');
    const storage = createMemoryDraftStorage();
    const { result } = renderHook(() =>
      useReview({
        workspace,
        manuscriptDir: DIR,
        login: 'budi',
        canPush: true,
        storage,
        base: BASE,
        applyMode: 'immediate',
        now: () => NOW,
      }),
    );
    await waitFor(() => expect(result.current.loading).toBe(false));

    await act(async () => {
      await result.current.stageDecision('sari-7k2g', 'accepted');
    });

    expect(await workspace.readFile(`${DIR}/blocks/_intro.qmd`)).toBe('Hi world');
    expect(result.current.threads[0]?.state).toBe('accepted');
    expect(result.current.unsavedCount).toBe(1);
    expect(result.current.revisions['blocks/_intro.qmd']).toBe(1);
  });
});

describe('useReview draft storage key', () => {
  it('stores the draft under review-draft:<scope>:<manuscriptDir>', async () => {
    const workspace = await workspaceWithSession();
    const { storage, keys } = recordingStorage();
    const { result } = renderHook(() =>
      useReview({
        workspace,
        manuscriptDir: DIR,
        scope: 'acme/paper',
        login: 'budi',
        canPush: true,
        storage,
        base: BASE,
        now: () => NOW,
      }),
    );
    await waitFor(() => expect(result.current.loading).toBe(false));

    act(() => {
      result.current.addItem({ comment: 'Draft note.' });
    });

    await waitFor(() => expect(keys).toContain(`review-draft:acme/paper:${DIR}`));
  });
});

describe('useReview draft scope isolation', () => {
  it('does not share draft items between scopes for the same manuscriptDir', async () => {
    const workspace = await workspaceWithSession();
    const storage = createMemoryDraftStorage();
    const first = renderHook(() =>
      useReview({
        workspace,
        manuscriptDir: DIR,
        scope: 'acme/one',
        login: 'budi',
        canPush: true,
        storage,
        base: BASE,
        now: () => NOW,
      }),
    );
    await waitFor(() => expect(first.result.current.loading).toBe(false));
    act(() => {
      first.result.current.addItem({ comment: 'Scoped to one.' });
    });
    await waitFor(() => expect(first.result.current.unsavedCount).toBe(1));

    const second = renderHook(() =>
      useReview({
        workspace,
        manuscriptDir: DIR,
        scope: 'acme/two',
        login: 'budi',
        canPush: true,
        storage,
        base: BASE,
        now: () => NOW,
      }),
    );
    await waitFor(() => expect(second.result.current.loading).toBe(false));

    expect(first.result.current.threads).toHaveLength(2);
    expect(second.result.current.threads).toHaveLength(1);
    expect(second.result.current.unsavedCount).toBe(0);
  });
});

describe('useReview save', () => {
  it('clears the draft and reloads sessions after a successful save', async () => {
    const workspace = await workspaceWithSession();
    const storage = createMemoryDraftStorage();
    const { deps } = saveDeps(workspace);
    const { result } = renderHook(() =>
      useReview({
        workspace,
        manuscriptDir: DIR,
        login: 'budi',
        canPush: true,
        storage,
        base: BASE,
        now: () => NOW,
        saveDeps: deps,
      }),
    );
    await waitFor(() => expect(result.current.loading).toBe(false));

    act(() => result.current.stageDecision('sari-7k2f', 'resolved'));
    expect(result.current.unsavedCount).toBe(1);

    await act(async () => {
      const outcome = await result.current.save();
      expect(outcome.ok).toBe(true);
    });

    expect(result.current.unsavedCount).toBe(0);
    const [thread] = result.current.threads;
    expect(thread?.state).toBe('resolved');
    expect(thread?.replies).toHaveLength(1);
    expect(thread?.replies[0]).toMatchObject({ author: 'budi', applied: true });
  });
});
