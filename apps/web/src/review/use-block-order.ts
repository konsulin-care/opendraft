/**
 * Manuscript block order for the review list.
 *
 * The review list groups threads by manuscript block, so it needs the
 * manuscript-relative block paths in assembly include order rather than in
 * file-name order. The paths are resolved through `listBlocks`, which reads
 * `article.qmd` and maps every include to its on-disk block file.
 */

import { useEffect, useState } from 'react';
import type { WorkspaceAdapter } from '@opendraft/workspace';
import { listBlocks } from '@opendraft/manuscript';

/** Shared empty order, so an unresolved manuscript keeps one stable array. */
const EMPTY: readonly string[] = [];

/**
 * Resolve the block paths a manuscript includes, in include order.
 *
 * @param ws - Workspace holding the manuscript.
 * @param dir - Manuscript directory, e.g. `manuscripts/demo`.
 * @returns One entry per included block file, in include order; empty until the
 *          first load resolves and when no workspace or directory is given.
 */
export function useBlockOrder(
  ws: WorkspaceAdapter | undefined,
  dir: string | undefined,
): readonly string[] {
  const [order, setOrder] = useState<readonly string[]>(EMPTY);

  useEffect(() => {
    if (ws === undefined || dir === undefined) {
      setOrder(EMPTY);
      return undefined;
    }
    let stale = false;
    void listBlocks(ws, dir)
      .then((items) => {
        if (stale) return;
        setOrder(items.map((item) => `blocks/${item.file}`));
      })
      .catch(() => {
        if (!stale) setOrder(EMPTY);
      });
    return () => {
      stale = true;
    };
  }, [ws, dir]);

  return order;
}
