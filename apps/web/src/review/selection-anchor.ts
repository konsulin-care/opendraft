/**
 * Translate a selection between the serialized (canonical) markdown an editor
 * works with and the raw markdown file a review item is anchored in.
 *
 * A selection made in the editor refers to canonical markdown, but review
 * items store code-point offsets into the raw `.qmd` text. Anchoring the
 * captured quote against the other text yields the matching range; when the
 * quote cannot be found the selection is dropped rather than guessed.
 */

import { anchorItem, captureAnchor } from '@opendraft/review';
import type { CapturedAnchor, ThreadItem } from '@opendraft/review';

/** Canonical markdown selection to relocate into the raw file. */
export interface CanonicalSelection {
  /** Serialized markdown the editor produced. */
  canonical: string;
  /** Raw markdown file text on disk. */
  raw: string;
  /** Inclusive code-point start offset in `canonical`. */
  start: number;
  /** Exclusive code-point end offset in `canonical`. */
  end: number;
}

/** Raw markdown anchored range to relocate back into canonical markdown. */
export interface RawSelection {
  /** Raw markdown file text on disk. */
  raw: string;
  /** Serialized markdown the editor produced. */
  canonical: string;
  /** Raw anchored range, as stored on a review item. */
  item: RawAnchor;
}

/** Code-point range of a review item in the raw file text. */
export interface RawAnchor {
  /** Inclusive code-point start offset in the raw text. */
  start: number;
  /** Exclusive code-point end offset in the raw text. */
  end: number;
  /** Text at `[start, end)`; ignored and re-derived from the raw text. */
  exact?: string;
  /** Text immediately before `start`; ignored and re-derived. */
  prefix?: string;
  /** Text immediately after `end`; ignored and re-derived. */
  suffix?: string;
}

/** Synthetic thread id for the intermediate anchor passed to `anchorItem`. */
const SELECTION_ID = 'selection';

/**
 * Anchor a captured quote in a target text and re-capture it there.
 *
 * @param source - Text and range the quote was captured from.
 * @param target - Text to locate the quote in.
 * @returns The anchor in the target text, or null when it was not located.
 */
function relocate(
  source: string,
  target: string,
  start: number,
  end: number,
): CapturedAnchor | null {
  const quote = captureAnchor(source, start, end);
  const item: ThreadItem = {
    id: SELECTION_ID,
    at: '1970-01-01T00:00:00Z',
    ...quote,
  };
  const found = anchorItem(item, target);
  if (found.start === undefined || found.end === undefined) return null;
  if (found.status === 'orphaned' || found.status === 'unanchored') return null;
  return captureAnchor(target, found.start, found.end);
}

/**
 * Capture a canonical markdown selection and anchor it in the raw file.
 *
 * @param selection - Canonical text, raw text and the selection offsets.
 * @returns Raw code-point anchor with re-derived context, or null when the
 * selection could not be relocated.
 */
export function anchorFromCanonical(
  selection: CanonicalSelection,
): CapturedAnchor | null {
  return relocate(
    selection.canonical,
    selection.raw,
    selection.start,
    selection.end,
  );
}

/**
 * Map a raw anchored range back to canonical markdown offsets.
 *
 * @param selection - Raw text, canonical text and the raw anchored range.
 * @returns Canonical code-point anchor with re-derived context, or null when
 * the range could not be relocated.
 */
export function rawToCanonical(
  selection: RawSelection,
): CapturedAnchor | null {
  return relocate(
    selection.raw,
    selection.canonical,
    selection.item.start,
    selection.item.end,
  );
}
