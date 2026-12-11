/**
 * Bounded cache of anchoring results for review thread items.
 *
 * Anchoring depends only on the item and the current text of the manuscript
 * files, so results are memoized by item id plus an FNV-1a hash of the text
 * that was consulted. Items anchored in a named file are keyed by that file's
 * text; cross-file lookups are keyed by every file of the manuscript.
 */

import { anchorAcrossFiles } from '@opendraft/review';
import type { FileAnchorResult, ThreadItem } from '@opendraft/review';

/** Anchoring function the cache wraps. */
export type AnchorFn = (item: ThreadItem, files: Map<string, string>) => FileAnchorResult;

/** Anchor result together with the file the quote was located in. */
export type CachedAnchorResult = FileAnchorResult;

/** Cache surface consumed by the review editor and reader. */
export interface AnchorCache {
  /**
   * Anchor an item, reusing a result stored for the same id and file text.
   *
   * @param item - Thread item carrying the anchor fields.
   * @param files - Map from manuscript-relative path to current raw text.
   * @returns The cached or freshly computed anchor result.
   */
  get(item: ThreadItem, files: Map<string, string>): CachedAnchorResult;
}

/** Maximum number of anchor results kept before the oldest is evicted. */
export const ANCHOR_CACHE_LIMIT = 500;

/** FNV-1a offset basis for 32-bit hashing. */
const FNV_OFFSET = 0x811c9dc5;

/** FNV-1a prime for 32-bit hashing. */
const FNV_PRIME = 0x01000193;

/**
 * Compute the 32-bit FNV-1a hash of a string as unsigned hexadecimal.
 *
 * @param text - Text to hash, including file names and separators as needed.
 * @returns Eight-character hexadecimal hash.
 */
export function fnv1a(text: string): string {
  let hash = FNV_OFFSET;
  for (let index = 0; index < text.length; index += 1) {
    hash ^= text.charCodeAt(index);
    hash = Math.imul(hash, FNV_PRIME);
  }
  return (hash >>> 0).toString(16).padStart(8, '0');
}

/**
 * Build the text the anchor result depends on.
 *
 * A text-level item whose named file is present is anchored only in that file;
 * every other lookup (missing file, block or manuscript level) searches all
 * files. File names are included so renamed or reordered files change the key.
 *
 * @param item - Thread item being anchored.
 * @param files - Map from manuscript-relative path to current raw text.
 * @returns Text that uniquely identifies the consulted content.
 */
function anchorSource(item: ThreadItem, files: Map<string, string>): string {
  if (
    item.start !== undefined &&
    item.file !== undefined &&
    files.has(item.file)
  ) {
    return files.get(item.file) as string;
  }

  const parts: string[] = [];
  for (const [file, text] of files) {
    parts.push(file, text);
  }
  return parts.join('\u0000');
}

/**
 * Create a bounded anchor cache backed by the given anchoring function.
 *
 * @param anchorFn - Anchoring function; defaults to {@link anchorAcrossFiles}.
 * @returns A new, empty anchor cache.
 */
export function createAnchorCache(anchorFn: AnchorFn = anchorAcrossFiles): AnchorCache {
  const entries = new Map<string, CachedAnchorResult>();

  return {
    get(item, files) {
      const key = `${item.id}\u0000${fnv1a(anchorSource(item, files))}`;
      const cached = entries.get(key);
      if (cached !== undefined) {
        entries.delete(key);
        entries.set(key, cached);
        return cached;
      }

      const result = anchorFn(item, files);
      if (entries.size >= ANCHOR_CACHE_LIMIT) {
        const oldest = entries.keys().next().value;
        if (oldest !== undefined) {
          entries.delete(oldest);
        }
      }
      entries.set(key, result);
      return result;
    },
  };
}
