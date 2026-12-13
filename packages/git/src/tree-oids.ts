import git from 'isomorphic-git';
import type { FsClient } from 'isomorphic-git';

/**
 * Compute the git blob id of a UTF-8 text.
 * @param text - File contents.
 * @returns SHA-1 hex of `blob <len>\0<bytes>`.
 */
export async function gitBlobOid(text: string): Promise<string> {
  const body = new TextEncoder().encode(text);
  const header = new TextEncoder().encode(`blob ${body.byteLength}\0`);
  const bytes = new Uint8Array(header.byteLength + body.byteLength);
  bytes.set(header, 0);
  bytes.set(body, header.byteLength);
  const digest = await globalThis.crypto.subtle.digest('SHA-1', bytes);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

/**
 * Read blob oids of every file in a tree without reading blob content.
 * @param fs - Repository filesystem.
 * @param dir - Repository directory path.
 * @param ref - Commit ref or oid.
 * @returns Map of path to blob oid.
 */
export async function readTreeOids(
  fs: FsClient,
  dir: string,
  ref: string,
): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  await git.walk({
    fs,
    dir,
    trees: [git.TREE({ ref })],
    map: async (path, [e]) => {
      if (!e || path === '.') return true;
      if ((await e.type()) === 'tree') return true;
      out.set(path, await e.oid());
      return true;
    },
  });
  return out;
}
