import { anchorItem } from './anchor';
import type { AnchorResult } from './anchor';
import type { ThreadItem } from './session-io';

/** Anchor outcome for an item, including the file the quote was found in. */
export type FileAnchorResult = AnchorResult & { file?: string };

/**
 * Anchor a thread item across the text files of a manuscript.
 *
 * When the item names a file that is present in `files`, only that file is
 * searched. If the named file is missing, every other file is tried with
 * the exact-match and bracket fallbacks and the first file that locates the
 * quote is reported. Block and manuscript level items stay `unanchored`.
 *
 * @param item - Thread item carrying the anchor and optional file path.
 * @param files - Map from manuscript-relative file path to current raw text.
 * @returns Anchor status with code-point offsets and the located file.
 */
export function anchorAcrossFiles(
  item: ThreadItem,
  files: Map<string, string>,
): FileAnchorResult {
  if (item.start === undefined) {
    return { status: 'unanchored' };
  }

  if (item.file !== undefined) {
    const ownText = files.get(item.file);
    if (ownText !== undefined) {
      return { ...anchorItem(item, ownText), file: item.file };
    }
  }

  for (const [file, text] of files) {
    if (file === item.file) {
      continue;
    }
    const result = anchorItem(item, text);
    if (result.status === 'in-place') {
      return { status: 'moved', start: result.start, end: result.end, file };
    }
    if (result.status !== 'orphaned' && result.status !== 'unanchored') {
      return { ...result, file };
    }
  }

  return { status: 'orphaned' };
}
