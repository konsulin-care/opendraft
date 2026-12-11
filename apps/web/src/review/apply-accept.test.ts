import { describe, expect, it } from 'vitest';

import type { Thread } from '@opendraft/review';
import { MemoryWorkspace } from '@opendraft/workspace';

import { applyAccepted } from './apply-accept';

/** Manuscript directory used by every fixture. */
const DIR = 'manuscripts/paper';

/** Block file the suggestion points at. */
const BLOCK = 'blocks/_intro.qmd';

/** Build a suggestion thread anchored to the block file. */
function suggestion(overrides: Partial<Thread> = {}): Thread {
  return {
    id: 'sari-7k2f',
    author: 'sari',
    kind: 'suggestion',
    file: BLOCK,
    start: 0,
    end: 5,
    exact: 'Hello',
    replace: 'Hi',
    base: 'a'.repeat(40),
    at: '2026-11-27T10:00:00Z',
    state: 'open',
    replies: [],
    ...overrides,
  };
}

/** Build a workspace holding one block file. */
async function workspaceWithBlock(text: string): Promise<MemoryWorkspace> {
  const workspace = new MemoryWorkspace();
  await workspace.writeFile(`${DIR}/${BLOCK}`, text);
  return workspace;
}

describe('applyAccepted', () => {
  it('splices the replace text into the raw block file at its anchored range', async () => {
    const workspace = await workspaceWithBlock('Hello 👋 world');

    const result = await applyAccepted(workspace, DIR, suggestion());

    expect(result).toMatchObject({ ok: true, file: BLOCK, text: 'Hi 👋 world' });
    expect(await workspace.readFile(`${DIR}/${BLOCK}`)).toBe('Hi 👋 world');
  });

  it('applies an insertion at its anchored point', async () => {
    const workspace = await workspaceWithBlock('Intro. Hello world');
    const thread = suggestion({ start: 0, end: 0, exact: '', replace: '## ' });

    const result = await applyAccepted(workspace, DIR, thread);

    expect(result).toMatchObject({ ok: true, file: BLOCK });
    expect(await workspace.readFile(`${DIR}/${BLOCK}`)).toBe('## Intro. Hello world');
  });

  it('refuses an orphaned suggestion without writing the file', async () => {
    const workspace = await workspaceWithBlock('Hello world');
    const original = await workspace.readFile(`${DIR}/${BLOCK}`);
    const thread = suggestion({
      id: 'sari-lost',
      exact: 'Zebra crossing',
      prefix: 'zzz',
      suffix: 'qqq',
      start: 40,
      end: 53,
    });

    const result = await applyAccepted(workspace, DIR, thread);

    expect(result).toEqual({ ok: false, reason: 'orphaned' });
    expect(await workspace.readFile(`${DIR}/${BLOCK}`)).toBe(original);
  });

  it('refuses a comment thread', async () => {
    const workspace = await workspaceWithBlock('Hello world');

    const result = await applyAccepted(workspace, DIR, suggestion({ kind: 'comment' }));

    expect(result).toEqual({ ok: false, reason: 'not-suggestion' });
  });
});
