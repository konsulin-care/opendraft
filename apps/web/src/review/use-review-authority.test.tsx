import { renderHook, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';

import { serializeSession } from '@opendraft/review';
import { MemoryWorkspace } from '@opendraft/workspace';

import { createMemoryDraftStorage } from './draft-store';
import { setTrustedSessions } from './load-sessions';
import { useReview } from './use-review';
import type { UseReviewOptions } from './use-review';

const DIR = 'manuscripts/paper';
const NOW = new Date('2026-11-27T10:15:00Z');
const BASE = 'a'.repeat(40);
const COMMIT = 'b'.repeat(40);
const ROOT_PATH = `${DIR}/_review/20261127-100000-sari.yml`;
const RESPONSE_PATH = `${DIR}/_review/20261127-110000-owner.yml`;
const ROOT = serializeSession({
  schema: 'opendraft/review@1',
  base: BASE,
  items: [
    {
      id: 'sari-7k2f',
      file: 'blocks/_intro.qmd',
      start: 0,
      end: 5,
      exact: 'Hello',
      replace: 'Hi',
      at: '2026-11-27T10:00:00Z',
    },
  ],
});
const ACCEPTED = serializeSession({
  schema: 'opendraft/review@1',
  base: BASE,
  items: [
    { re: 'sari-7k2f', decision: 'accepted', commit: COMMIT, at: '2026-11-27T11:00:00Z' },
  ],
});

/** Workspace holding one suggestion and one maintainer decision. */
async function workspaceWithDecision(): Promise<MemoryWorkspace> {
  const workspace = new MemoryWorkspace();
  await workspace.writeFile(ROOT_PATH, ROOT);
  await workspace.writeFile(RESPONSE_PATH, ACCEPTED);
  return workspace;
}

/** Mount useReview with test defaults and wait for the load to finish. */
async function setup(
  workspace: MemoryWorkspace,
  overrides: Partial<UseReviewOptions> = {},
) {
  const hook = renderHook(() =>
    useReview({
      workspace,
      manuscriptDir: DIR,
      login: 'budi',
      canPush: false,
      storage: createMemoryDraftStorage(),
      base: BASE,
      now: () => NOW,
      ...overrides,
    }),
  );
  await waitFor(() => expect(hook.result.current.loading).toBe(false));
  return hook;
}

describe('useReview session authority', () => {
  afterEach(() => setTrustedSessions(null));

  it('applies a maintainer acceptance from a trusted session for a viewer without push', async () => {
    setTrustedSessions(null);
    const { result } = await setup(await workspaceWithDecision(), {
      login: 'budi',
      canPush: false,
    });

    expect(result.current.threads[0]?.state).toBe('accepted');
    expect(result.current.threads[0]?.commit).toBe(COMMIT);
  });

  it('does not apply a decision from a pending session for a viewer with push', async () => {
    setTrustedSessions(new Map());
    const { result } = await setup(await workspaceWithDecision(), {
      login: 'owner',
      canPush: true,
    });

    expect(result.current.threads[0]?.state).toBe('open');
    expect(result.current.threads[0]?.replies[0]?.applied).toBe(false);
    expect(result.current.threads[0]?.replies[0]?.pending).toBe(true);
  });
});
