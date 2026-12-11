/**
 * Owner publish tests: "Save & publish" delivers the session to the owner's
 * draft branch and merges the resulting pull request with a merge commit,
 * guarded by the head sha the save produced.
 */
import { describe, expect, it, vi } from 'vitest';

import type { MergePullResult } from '../github/bff-review';
import type { PublishOwnDeps } from './publish-own';
import { publishOwnChanges } from './publish-own';

const HEAD = 'a'.repeat(40);
const MERGED = 'b'.repeat(40);
const TITLE = 'Fix the intro';
const NUMBER = 7;

/** Dependencies whose save, head lookup and merge are recording fakes. */
function makeDeps(merge: MergePullResult = { kind: 'merged', sha: MERGED }) {
  const order: string[] = [];
  const deps: PublishOwnDeps = {
    send: vi.fn(async () => {
      order.push('send');
      return NUMBER;
    }),
    headSha: vi.fn(async () => {
      order.push('headSha');
      return HEAD;
    }),
    mergePull: vi.fn(async () => {
      order.push('merge');
      return merge;
    }),
  };
  return { deps, order };
}

describe('publishOwnChanges', () => {
  it('merges the own pull request with the head sha after saving', async () => {
    const { deps, order } = makeDeps();

    await expect(publishOwnChanges(deps, { title: TITLE })).resolves.toEqual({
      kind: 'published',
      sha: MERGED,
    });

    expect(deps.send).toHaveBeenCalledWith(TITLE);
    expect(deps.headSha).toHaveBeenCalledWith(NUMBER);
    expect(deps.mergePull).toHaveBeenCalledWith(NUMBER, HEAD);
    expect(order).toEqual(['send', 'headSha', 'merge']);
  });

  it('returns changes-arrived without merging when the head moved', async () => {
    const { deps } = makeDeps({ kind: 'head-moved' });

    await expect(publishOwnChanges(deps, { title: TITLE })).resolves.toEqual({
      kind: 'changes-arrived',
    });

    expect(deps.mergePull).toHaveBeenCalledTimes(1);
  });

  it('returns merge-commits-disabled when the repository refuses merge commits', async () => {
    const { deps } = makeDeps({ kind: 'not-mergeable' });

    await expect(publishOwnChanges(deps, { title: TITLE })).resolves.toEqual({
      kind: 'merge-commits-disabled',
    });
  });
});
