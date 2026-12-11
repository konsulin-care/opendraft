/**
 * Load a block file's text once the block has earned mounting.
 *
 * Reads at most once per path and revision; a path or revision change
 * triggers a fresh read and the cleanup marks an in-flight read stale.
 */
import { useEffect, useState } from 'react';
import type { WorkspaceAdapter } from '@opendraft/workspace';

/** Text loaded for one path at one revision. */
interface LoadedText {
  path: string;
  revision: number;
  text: string;
}

/**
 * Load the block file text once the block has earned mounting.
 *
 * A revision bump (e.g. an immediate suggestion accept rewrote the file)
 * re-reads the file so the editor rebuilds from the spliced raw text.
 *
 * @param ws - Workspace holding the manuscript.
 * @param path - Path of the block file, e.g. `.../blocks/short.qmd`.
 * @param mounted - Whether the editor has earned mounting.
 * @param revision - Revision counter of the file; a change forces a re-read.
 * @returns The file text, or `null` while the load is pending.
 */
export function useBlockFileText(
  ws: WorkspaceAdapter,
  path: string,
  mounted: boolean,
  revision = 0,
): string | null {
  const [loaded, setLoaded] = useState<LoadedText | null>(null);
  useEffect(() => {
    if (!mounted) return undefined;
    if (loaded?.path === path && loaded.revision === revision) return undefined;
    let stale = false;
    void ws.readFile(path).then((text) => {
      if (!stale) setLoaded({ path, revision, text: text ?? '' });
    });
    return () => {
      stale = true;
    };
  }, [mounted, loaded, ws, path, revision]);
  return loaded !== null && loaded.path === path && loaded.revision === revision
    ? loaded.text
    : null;
}
