import type { WorkspaceAdapter } from '@opendraft/workspace';

/** Error message raised by every mutating call on a lazy workspace. */
const READ_ONLY_ERROR = 'read-only workspace';

/** One file in the repository tree, addressed by its git blob SHA. */
export interface LazyWorkspaceEntry {
  path: string;
  sha: string;
}

/** Inputs needed to build a lazy, read-only workspace. */
export interface LazyWorkspaceOptions {
  /** Full repository tree; supplies paths and blob SHAs without content. */
  entries: LazyWorkspaceEntry[];
  /** Content already available without a network round trip, keyed by path. */
  eager: Map<string, string>;
  /** Download one blob's text by path and git blob SHA. */
  fetchBlob(path: string, sha: string): Promise<string>;
}

/** Remove a leading `./` and trailing slashes, keeping separators as `/`. */
function normalize(path: string): string {
  return path
    .replace(/^\.\//, '')
    .replace(/\\/g, '/')
    .replace(/\/+$/, '');
}

/**
 * Build a read-only workspace backed by a tree manifest and on-demand blobs.
 *
 * Directory listings and path lookups use the manifest only; file content is
 * returned from `eager` when present, otherwise fetched once and memoized.
 *
 * @param options - Tree entries, eager content, and the blob fetcher.
 * @returns Adapter whose every read resolves against the manifest.
 */
export function lazyWorkspace(options: LazyWorkspaceOptions): WorkspaceAdapter {
  const { eager, fetchBlob } = options;
  const entries = new Map(options.entries.map((entry) => [normalize(entry.path), entry.sha]));
  const loaded = new Map<string, string>();

  return {
    async readFile(path: string): Promise<string | null> {
      const key = normalize(path);
      if (!entries.has(key)) return null;

      const eagerText = eager.get(key);
      if (eagerText !== undefined) return eagerText;

      const memoized = loaded.get(key);
      if (memoized !== undefined) return memoized;

      const sha = entries.get(key) as string;
      const text = await fetchBlob(key, sha);
      loaded.set(key, text);
      return text;
    },

    async writeFile(): Promise<void> {
      throw new Error(READ_ONLY_ERROR);
    },

    async deleteFile(): Promise<void> {
      throw new Error(READ_ONLY_ERROR);
    },

    async listFiles(dir: string): Promise<string[]> {
      const normalizedDir = normalize(dir);
      const prefix = normalizedDir === '' ? '' : `${normalizedDir}/`;
      const names: string[] = [];

      for (const path of entries.keys()) {
        if (!path.startsWith(prefix)) continue;
        const relative = path.slice(prefix.length);
        if (relative !== '' && !relative.includes('/')) names.push(relative);
      }
      return names;
    },

    async listAll(): Promise<string[]> {
      return [...entries.keys()].sort();
    },
  };
}
