// @vitest-environment jsdom
/**
 * useBlockOrder: the hook reports the manuscript-relative paths of every
 * included block file in assembly include order, not in path order.
 */
import { describe, expect, it } from 'vitest';
import { renderHook, waitFor } from '@testing-library/react';
import { MemoryWorkspace } from '@opendraft/workspace';
import { useBlockOrder } from './use-block-order';

/** Manuscript directory used by the fixture. */
const DIR = 'manuscripts/order';

/** Legacy include form so the resolver falls back to the bare block file. */
const ARTICLE = [
  '---',
  'metadata-files:',
  '- _author.yml',
  '---',
  '',
  '{{< include blocks/_zeta.qmd >}}',
  '',
  '{{< include blocks/_alpha.qmd >}}',
  '',
  '{{< include blocks/middle.qmd >}}',
  '',
  '::: {#refs}',
  ':::',
  '',
].join('\n');

/**
 * Write the fixture manuscript into a memory workspace.
 *
 * @returns The populated workspace.
 */
async function makeWorkspace(): Promise<MemoryWorkspace> {
  const ws = new MemoryWorkspace();
  await ws.writeFile(`${DIR}/article.qmd`, ARTICLE);
  await ws.writeFile(`${DIR}/blocks/_zeta.qmd`, '# Zeta\n\nZeta body.\n');
  await ws.writeFile(`${DIR}/blocks/_alpha.qmd`, '# Alpha\n\nAlpha body.\n');
  await ws.writeFile(`${DIR}/blocks/middle.qmd`, '# Middle\n\nMiddle body.\n');
  return ws;
}

describe('useBlockOrder', () => {
  it('returns blocks/<file> paths in manuscript include order', async () => {
    const ws = await makeWorkspace();

    const { result } = renderHook(() => useBlockOrder(ws, DIR));

    await waitFor(() =>
      expect(result.current).toEqual([
        'blocks/_zeta.qmd',
        'blocks/_alpha.qmd',
        'blocks/middle.qmd',
      ]),
    );
  });

  it('returns no paths without a workspace', () => {
    const { result } = renderHook(() => useBlockOrder(undefined, undefined));

    expect(result.current).toEqual([]);
  });
});
