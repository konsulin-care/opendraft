/**
 * Suggestion file scoping and local change detection.
 *
 * Only `opendraft.yml` and `manuscripts/**` are part of a suggestion. Local
 * changes are compared against a per-file content digest so untouched files
 * are never written back over newer upstream content.
 */

import { getFileCapability } from '../project/file-capability';

/** Extensions always treated as binary. */
const BINARY_EXTENSIONS = new Set([
  'png', 'jpg', 'jpeg', 'gif', 'webp', 'bmp', 'ico', 'tif', 'tiff', 'pdf',
  'zip', 'gz', 'tgz', 'tar', '7z', 'docx', 'xlsx', 'pptx', 'odt', 'ods',
  'woff', 'woff2', 'ttf', 'otf', 'eot', 'mp3', 'mp4', 'mov', 'wav', 'ogg', 'webm',
]);

/**
 * Decide whether a path (and optional content) is binary.
 *
 * @param path - Repository-relative file path.
 * @param content - Optional file content to sniff.
 * @returns `true` for binary extensions or binary-looking content.
 */
export function isBinaryPath(path: string, content?: string | null): boolean {
  const name = path.slice(path.lastIndexOf('/') + 1);
  const dot = name.lastIndexOf('.');
  if (dot >= 0 && BINARY_EXTENSIONS.has(name.slice(dot + 1).toLowerCase())) return true;
  if (content == null) return false;
  if (content.slice(0, 8000).includes('\u0000')) return true;
  return getFileCapability(path, content) === 'binary';
}

/**
 * Keep only suggestion-scoped, non-binary entries.
 *
 * @param files - Map of path to content.
 * @returns New map of scoped text files.
 */
export function scopedText(files: ReadonlyMap<string, string>): Map<string, string> {
  const out = new Map<string, string>();
  for (const [path, content] of files) {
    if (isSuggestionPath(path) && !isBinaryPath(path, content)) out.set(path, content);
  }
  return out;
}

/** File name of the OpenDraft project configuration. */
const CONFIG_FILE = 'opendraft.yml';

/** Directory that contains manuscript sources. */
const MANUSCRIPTS_DIR = 'manuscripts/';

/** Suffix of the local review draft, which is never committed. */
const LOCAL_DRAFT_SUFFIX = '/_review/.draft.json';

/**
 * Decide whether a path belongs to a suggestion.
 *
 * The local review draft under `manuscripts/<id>/_review/.draft.json` is
 * excluded: it is workspace-only state and must never reach a commit.
 *
 * @param path - Repository-relative file path.
 * @returns `true` for `opendraft.yml` and anything under `manuscripts/` except the local draft.
 */
export function isSuggestionPath(path: string): boolean {
  if (path === CONFIG_FILE) {
    return true;
  }
  return path.startsWith(MANUSCRIPTS_DIR) && !path.endsWith(LOCAL_DRAFT_SUFFIX);
}

/**
 * Hash file content with 32-bit FNV-1a.
 *
 * The hash is deterministic across platforms and runs, which is all the
 * digest needs: it detects whether a file changed since it was synced.
 *
 * @param content - File content to hash.
 * @returns Eight-character hexadecimal digest.
 */
function hashContent(content: string): string {
  let hash = 0x811c9dc5;

  for (let index = 0; index < content.length; index += 1) {
    hash ^= content.charCodeAt(index);
    hash = Math.imul(hash, 0x01000193);
  }

  return (hash >>> 0).toString(16).padStart(8, '0');
}

/**
 * Build a content digest for the suggestion-scoped files.
 *
 * Paths outside the suggestion scope are ignored.
 *
 * @param files - Map of repository-relative path to file content.
 * @returns Record of scoped path to content digest.
 */
export function fileDigest(files: ReadonlyMap<string, string>): Record<string, string> {
  const digest: Record<string, string> = {};

  for (const [path, content] of files) {
    if (isSuggestionPath(path)) {
      digest[path] = hashContent(content);
    }
  }

  return digest;
}

/** Local files that differ from the digest, plus paths removed locally. */
export interface LocalChanges {
  /** Scoped local paths whose content is new or differs from the digest. */
  changed: Map<string, string>;
  /** Digest paths that no longer exist locally. */
  removed: string[];
}

/**
 * Compare local files against a previously stored digest.
 *
 * Only suggestion-scoped paths are reported. A local path is changed when the
 * digest has no entry for it or its content hash differs; a digest path
 * missing from the local map is removed.
 *
 * @param local - Map of local repository-relative path to file content.
 * @param digest - Previously stored record of path to content digest.
 * @returns Changed local files and removed digest paths.
 */
export function localChanges(
  local: ReadonlyMap<string, string>,
  digest: Record<string, string>,
): LocalChanges {
  const changed = new Map<string, string>();

  for (const [path, content] of local) {
    if (isSuggestionPath(path) && digest[path] !== hashContent(content)) {
      changed.set(path, content);
    }
  }

  const removed = Object.keys(digest).filter(
    (path) => isSuggestionPath(path) && !local.has(path),
  );

  return { changed, removed };
}

/**
 * Decide whether local files differ from a digest.
 *
 * @param local - Map of local repository-relative path to file content.
 * @param digest - Previously stored record of path to content digest.
 * @returns `true` when {@link localChanges} reports a change or removal.
 */
export function isDirty(
  local: ReadonlyMap<string, string>,
  digest: Record<string, string>,
): boolean {
  const { changed, removed } = localChanges(local, digest);
  return changed.size > 0 || removed.length > 0;
}
