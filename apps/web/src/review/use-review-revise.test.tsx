/**
 * useReview revise and retract tests: store-backed staging, the fold effect on
 * thread and reply text, the `edited` marker and the hidden retracted thread.
 */
import { act, renderHook, waitFor } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { serializeSession } from '@opendraft/review';
import { MemoryWorkspace } from '@opendraft/workspace';

import { createMemoryDraftStorage } from './draft-store';
import { useReview } from './use-review';
import type { UseReviewOptions } from './use-review';

const DIR = 'manuscripts/paper';
const NOW = new Date('2026-11-27T10:15:00Z');
const BASE = 'a'.repeat(40);

/** Session path, whose login part names the thread author. */
const SESSION_PATH = `${DIR}/_review/20261127-100000-budi.yml`;

/** Thread authored by the viewer with one reply authored by the viewer. */
const SESSION = serializeSession({
  schema: 'opendraft/review@1',
  base: BASE,
  items: [
    {
      id: 'budi-7k2f',
      file: 'blocks/_intro.qmd',
      start: 0,
      end: 5,
      exact: 'Hello',
      comment: 'Old text.',
      at: '2026-11-27T10:00:00Z',
    },
    {
      re: 'budi-7k2f',
      id: 'budi-r001',
      comment: 'Reply text.',
      at: '2026-11-27T10:05:00Z',
    },
  ],
});

/** Workspace holding the review session. */
async function workspaceWithSession(): Promise<MemoryWorkspace> {
  const workspace = new MemoryWorkspace();
  await workspace.writeFile(SESSION_PATH, SESSION);
  return workspace;
}

/** Mount useReview, wait for loading and return the hook. */
async function setup(overrides: Partial<UseReviewOptions> = {}) {
  const workspace = overrides.workspace ?? (await workspaceWithSession());
  const storage = overrides.storage ?? createMemoryDraftStorage();
  const hook = renderHook(() =>
    useReview({
      manuscriptDir: DIR,
      login: 'budi',
      canPush: false,
      base: BASE,
      now: () => NOW,
      ...overrides,
      workspace,
      storage,
    }),
  );
  await waitFor(() => expect(hook.result.current.loading).toBe(false));
  return hook;
}

describe('useReview revise', () => {
  it('revises an own thread root and marks it edited', async () => {
    const hook = await setup();

    act(() => hook.result.current.revise('budi-7k2f', { comment: 'New text.' }));

    await waitFor(() => expect(hook.result.current.threads[0]?.comment).toBe('New text.'));
    expect(hook.result.current.threads[0]?.edited).toBe(true);
    expect(hook.result.current.threads[0]?.revisions).toHaveLength(1);
  });

  it('revises an own reply comment', async () => {
    const hook = await setup();

    act(() => hook.result.current.revise('budi-r001', { comment: 'Edited reply.' }));

    await waitFor(() =>
      expect(hook.result.current.threads[0]?.replies[0]?.comment).toBe('Edited reply.'),
    );
    expect(hook.result.current.threads[0]?.replies[0]?.edited).toBe(true);
  });

  it('counts a staged revision as unsaved work', async () => {
    const hook = await setup();

    act(() => hook.result.current.revise('budi-7k2f', { comment: 'New text.' }));

    await waitFor(() => expect(hook.result.current.unsavedCount).toBeGreaterThan(0));
  });
});

describe('useReview retract', () => {
  it('retracts an own thread and removes it from the thread view', async () => {
    const hook = await setup();

    act(() => hook.result.current.retract('budi-7k2f'));

    await waitFor(() => expect(hook.result.current.threads[0]?.retracted).toBe(true));
    expect(hook.result.current.view.groups.flatMap((group) => group.threads)).toHaveLength(0);
  });

  it('retracts an own reply without retracting the thread', async () => {
    const hook = await setup();

    act(() => hook.result.current.retract('budi-r001'));

    await waitFor(() => expect(hook.result.current.threads[0]?.replies[0]?.retracted).toBe(true));
    expect(hook.result.current.threads[0]?.retracted).toBeUndefined();
  });
});
