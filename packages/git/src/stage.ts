import git from 'isomorphic-git';
import type { FsClient } from 'isomorphic-git';
import { isIgnoredPath } from './ignore.js';

interface ReadFs {
  readFile: (p: string, enc: 'utf8') => Promise<string | Uint8Array>;
}

function joinPath(dir: string, filepath: string): string {
  const base = dir === '/' ? '' : dir.replace(/\/+$/, '');
  return `${base}/${filepath.replace(/^\/+/, '')}`;
}

/**
 * Stage changed files with git-correct ignore handling.
 * @param fs - Isomorphic-git filesystem client.
 * @param dir - Repository directory.
 * @param filepaths - Repo-relative paths to consider.
 * @returns Resolves once changed, non-ignored paths are staged.
 */
export async function stagePaths(
  fs: FsClient,
  dir: string,
  filepaths: string[],
): Promise<void> {
  if (filepaths.length === 0) return;
  const promises = (fs as unknown as { promises: ReadFs }).promises;
  const read = async (p: string): Promise<string | null> => {
    try {
      const out = await promises.readFile(joinPath(dir, p), 'utf8');
      return typeof out === 'string' ? out : new TextDecoder().decode(out);
    } catch {
      return null;
    }
  };
  const wanted = new Set(filepaths);
  const matrix = await git.statusMatrix({ fs, dir, filepaths, ignored: true });
  for (const [filepath, head, workdir, stage] of matrix) {
    if (!wanted.has(filepath)) continue;
    if (await isIgnoredPath(read, filepath)) continue;
    if (workdir === 0) {
      if (head === 1 || stage !== 0) {
        try {
          await git.remove({ fs, dir, filepath });
        } catch {
          // Already absent from the index.
        }
      }
      continue;
    }
    if (head === 1 && workdir === 1 && stage === 1) continue;
    await git.add({ fs, dir, filepath, force: true });
  }
}
