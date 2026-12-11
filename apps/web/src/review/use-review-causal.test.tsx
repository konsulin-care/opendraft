import { act, renderHook, waitFor } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { serializeSession } from '@opendraft/review';
import { MemoryWorkspace } from '@opendraft/workspace';

import { createMemoryDraftStorage } from './draft-store';
import { useReview } from './use-review';

const DIR = 'manuscripts/paper';
const NOW = new Date('2026-11-27T10:15:00Z');
const BASE = 'a'.repeat(40);
const FUTURE_PATH = `${DIR}/_review/20261127-120000-sari.yml`;
const FUTURE_AT = '2026-11-27T12:00:00Z';
const THREAD = 'sari-7k2f';
const ROOT = serializeSession({
  schema: 'opendraft/review@1',
  base: BASE,
  items: [
    {
      id: THREAD,
      file: 'blocks/_intro.qmd',
      start: 0,
      end: 5,
      exact: 'Hello',
      comment: 'A note written in the future.',
      at: FUTURE_AT,
    },
  ],
});

/**
 * Mount useReview over a session whose thread is dated after the test clock.
 *
 * @returns The rendered hook once loading finished.
 */
async function setup() {
  const workspace = new MemoryWorkspace();
  await workspace.writeFile(FUTURE_PATH, ROOT);
  const storage = createMemoryDraftStorage();
  const now = () => NOW;
  const hook = renderHook(() =>
    useReview({
      workspace,
      manuscriptDir: DIR,
      login: 'budi',
      canPush: false,
      storage,
      base: BASE,
      now,
    }),
  );
  await waitFor(() => expect(hook.result.current.loading).toBe(false));
  return hook;
}

describe('useReview causal timestamps', () => {
  it('stamps a reply after a thread whose latest item is in the future', async () => {
    const { result } = await setup();

    let at = '';
    act(() => {
      at = result.current.reply(THREAD, 'Noted.')?.at ?? '';
    });

    expect(Date.parse(at)).toBeGreaterThan(Date.parse(FUTURE_AT));
    const thread = result.current.threads.find((entry) => entry.id === THREAD);
    expect(thread?.replies[0]?.at).toBe(at);
  });
});
