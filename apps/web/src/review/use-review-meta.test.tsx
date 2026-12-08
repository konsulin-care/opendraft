import { act, renderHook, waitFor } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { parseSession } from '@opendraft/review';
import { MemoryWorkspace } from '@opendraft/workspace';

import { createMemoryDraftStorage, reviewDraftStorageKey } from './draft-store';
import type { ReviewSaveDeps } from './save-review';
import { readSessionMeta } from './session-meta';
import { useReview } from './use-review';
import type { UseReviewOptions } from './use-review';

const DIR = 'manuscripts/paper';
const NOW = new Date('2026-11-27T10:15:00Z');
const BASE = 'a'.repeat(40);
const DRAFT_KEY = reviewDraftStorageKey(DIR, DIR);
const REQUEST = {
  reviewers: ['sari', 'budi-2'],
  due: '2026-12-01',
  message: 'Please review this round',
};
const META = { verdict: 'changes-requested' as const, request: REQUEST };

/** Mount useReview with test defaults, wait for loading and return the hook. */
async function setup(workspace: MemoryWorkspace, overrides: Partial<UseReviewOptions> = {}) {
  const storage = overrides.storage ?? createMemoryDraftStorage();
  const hook = renderHook(() =>
    useReview({
      workspace,
      manuscriptDir: DIR,
      login: 'budi',
      canPush: true,
      storage,
      base: BASE,
      now: () => NOW,
      ...overrides,
    }),
  );
  await waitFor(() => expect(hook.result.current.loading).toBe(false));
  return hook;
}

/** Recording save dependencies that write sessions into the workspace. */
function saveDeps(workspace: MemoryWorkspace): ReviewSaveDeps {
  const pending = new Map<string, string>();
  return {
    async readPrevious(path) {
      return workspace.readFile(path);
    },
    async writeFiles(files) {
      for (const [path, content] of files) pending.set(path, content);
    },
    async commit() {
      for (const [path, content] of pending) await workspace.writeFile(path, content);
      pending.clear();
      return 'b'.repeat(40);
    },
    async push() {
      return 'ok';
    },
    async createReviewBranch() {},
    async openPullRequest() {},
    async clearDraft() {},
  };
}

/** Save the hook's staged work and return the parsed session file. */
async function saveAndRead(
  hook: Awaited<ReturnType<typeof setup>>,
  workspace: MemoryWorkspace,
) {
  let path = '';
  await act(async () => {
    const outcome = await hook.result.current.save();
    expect(outcome.ok).toBe(true);
    if (outcome.ok) path = outcome.sessionPath;
  });
  expect(path).not.toBe('');
  return parseSession((await workspace.readFile(path)) ?? '');
}

describe('useReview session meta verdict', () => {
  it('saves the staged verdict and request then clears them', async () => {
    const workspace = new MemoryWorkspace();
    const storage = createMemoryDraftStorage();
    const hook = await setup(workspace, { saveDeps: saveDeps(workspace), storage });

    act(() => hook.result.current.setSessionMeta(META));
    expect(hook.result.current.sessionMeta).toEqual(META);
    expect(hook.result.current.unsavedCount).toBe(1);

    const parsed = await saveAndRead(hook, workspace);
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;

    expect(parsed.session.verdict).toBe('changes-requested');
    expect(parsed.session.request).toEqual(REQUEST);
    expect(hook.result.current.sessionMeta).toEqual({});
    expect(await readSessionMeta(storage, DRAFT_KEY)).toEqual({});
    expect(hook.result.current.unsavedCount).toBe(0);
  });
});

describe('useReview session meta request', () => {
  it('counts a staged request alone as unsaved and saves an empty items list', async () => {
    const workspace = new MemoryWorkspace();
    const hook = await setup(workspace, { saveDeps: saveDeps(workspace) });

    act(() => hook.result.current.setSessionMeta({ request: REQUEST }));
    expect(hook.result.current.unsavedCount).toBe(1);

    const parsed = await saveAndRead(hook, workspace);
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;

    expect(parsed.session.request).toEqual(REQUEST);
    expect(parsed.session.verdict).toBeUndefined();
    expect(parsed.session.items).toEqual([]);
  });
});

describe('useReview session meta merge', () => {
  it('keeps a staged request when staging a verdict after it', async () => {
    const workspace = new MemoryWorkspace();
    const storage = createMemoryDraftStorage();
    const hook = await setup(workspace, { saveDeps: saveDeps(workspace), storage });

    act(() => hook.result.current.setSessionMeta({ request: REQUEST }));
    act(() => hook.result.current.setSessionMeta({ verdict: 'changes-requested' }));

    expect(hook.result.current.sessionMeta).toEqual(META);
    await waitFor(async () => {
      expect(await readSessionMeta(storage, DRAFT_KEY)).toEqual(META);
    });
  });

  it('removes only the request when set to undefined', async () => {
    const workspace = new MemoryWorkspace();
    const storage = createMemoryDraftStorage();
    const hook = await setup(workspace, { saveDeps: saveDeps(workspace), storage });

    act(() => hook.result.current.setSessionMeta(META));
    act(() => hook.result.current.setSessionMeta({ request: undefined }));

    expect(hook.result.current.sessionMeta).toEqual({ verdict: 'changes-requested' });
    await waitFor(async () => {
      expect(await readSessionMeta(storage, DRAFT_KEY)).toEqual({
        verdict: 'changes-requested',
      });
    });
  });
});

describe('useReview session meta from', () => {
  it('reloads a staged from without changing unsavedCount', async () => {
    const workspace = new MemoryWorkspace();
    const storage = createMemoryDraftStorage();
    const hook = await setup(workspace, { storage });

    act(() => hook.result.current.setSessionMeta({ from: 'sari' }));
    expect(hook.result.current.sessionMeta).toEqual({ from: 'sari' });
    expect(hook.result.current.unsavedCount).toBe(0);

    await waitFor(async () => {
      expect(await readSessionMeta(storage, DRAFT_KEY)).toEqual({ from: 'sari' });
    });

    hook.unmount();
    const reloaded = await setup(workspace, { storage });
    expect(reloaded.result.current.sessionMeta).toEqual({ from: 'sari' });
    expect(reloaded.result.current.unsavedCount).toBe(0);
  });
});

describe('useReview rounds', () => {
  it('exposes rounds including the unsaved draft request', async () => {
    const hook = await setup(new MemoryWorkspace());

    expect(hook.result.current.rounds).toEqual([]);

    act(() => hook.result.current.setSessionMeta({ request: REQUEST }));

    expect(hook.result.current.rounds).toHaveLength(1);
    expect(hook.result.current.rounds[0]).toMatchObject({
      index: 1,
      author: 'budi',
      reviewers: REQUEST.reviewers,
      due: REQUEST.due,
      awaiting: REQUEST.reviewers,
    });
  });
});
