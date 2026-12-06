/**
 * Raw-text ranges of the review threads anchored in one block file.
 *
 * Threads and suggestions are anchored against the canonical block body, but
 * decorations need offsets in the original raw file (heading included). These
 * helpers keep that offset math out of the block review hook.
 */

import { toCodePoints } from '@opendraft/review';
import type { Thread, ThreadItem } from '@opendraft/review';
import { splitHeading } from '@opendraft/manuscript';
import type { Node as PmNode } from '@milkdown/kit/prose/model';
import type { EditorView } from '@milkdown/kit/prose/view';
import { docRanges } from './active-gutter';
import type { ReviewRawRange } from './active-gutter';
import { createAnchorCache } from './anchor-cache';
import { setSuggestions } from './review-decorations';
import type { SuggestionRange } from './review-decorations';
import { CLOSED_STATES } from './thread-view';

/** A suggestion range in raw-text code points. */
export interface SuggestionRawRange extends ReviewRawRange {
  /** Literal replacement text of the suggestion. */
  replace: string;
  /** Whether the viewer authored the suggestion. */
  own: boolean;
}

/** Split a raw block file into its canonical body and heading offset. */
export function splitBlock(rawText: string): { body: string; headingCp: number } {
  const body = splitHeading(rawText).body;
  return { body, headingCp: toCodePoints(rawText).length - toCodePoints(body).length };
}

/**
 * Map the comment thread ranges of one block file into raw-text code points.
 *
 * Only comment threads qualify: suggestions render through the suggestion
 * decoration layer (struck text plus replacement text), never as a thread
 * tint, a depth class or an insertion caret.
 */
export function rawRanges(
  threads: readonly Thread[],
  file: string,
  rawText: string,
): ReviewRawRange[] {
  const files = new Map([[file, rawText]]);
  const cache = createAnchorCache();
  const { headingCp } = splitBlock(rawText);
  const ranges: ReviewRawRange[] = [];
  for (const thread of threads) {
    if (thread.file !== file || thread.start === undefined) continue;
    if (thread.kind !== 'comment') continue;
    if (CLOSED_STATES.has(thread.state)) continue;
    const located = cache.get(thread as ThreadItem, files);
    if (located.start === undefined || located.end === undefined) continue;
    ranges.push({
      threadId: thread.id,
      start: located.start - headingCp,
      end: located.end - headingCp,
      outdated: located.status !== 'in-place',
    });
  }
  return ranges;
}

/**
 * Map the open suggestions of one block file into raw-text code points.
 *
 * Only open threads of kind `suggestion` anchored in the given file qualify.
 * Every returned range carries its replacement text and whether the viewer
 * authored it.
 *
 * @param threads - Threads folded for the manuscript.
 * @param file - Manuscript-relative block path the body renders.
 * @param rawText - Original raw text of the block file.
 * @param me - Login of the viewer.
 * @returns Suggestion ranges in raw-text code points.
 */
export function suggestionRawRanges(
  threads: readonly Thread[],
  file: string,
  rawText: string,
  me: string,
): SuggestionRawRange[] {
  const files = new Map([[file, rawText]]);
  const cache = createAnchorCache();
  const { headingCp } = splitBlock(rawText);
  const ranges: SuggestionRawRange[] = [];
  for (const thread of threads) {
    if (
      thread.file !== file ||
      thread.kind !== 'suggestion' ||
      thread.state !== 'open' ||
      thread.start === undefined ||
      thread.replace === undefined
    ) {
      continue;
    }
    const located = cache.get(thread as ThreadItem, files);
    if (located.start === undefined || located.end === undefined) continue;
    ranges.push({
      threadId: thread.id,
      start: located.start - headingCp,
      end: located.end - headingCp,
      outdated: located.status !== 'in-place',
      replace: thread.replace,
      own: thread.author === me,
    });
  }
  return ranges;
}

/**
 * Map raw suggestion ranges into editor positions.
 *
 * Collapsed raw ranges (insertions) become collapsed editor ranges so the
 * decoration only draws the replacement widget.
 *
 * @param doc - Document the decorations belong to.
 * @param body - Canonical block body the editor renders.
 * @param ranges - Suggestion ranges in raw-text code points.
 * @returns Suggestion ranges in editor positions.
 */
export function suggestionPositions(
  doc: PmNode,
  body: string,
  ranges: readonly SuggestionRawRange[],
): SuggestionRange[] {
  const widened = ranges.map((range) =>
    (range.end > range.start ? range : { ...range, end: range.start + 1 }));
  const sources = new Map(ranges.map((range) => [range.threadId, range]));
  return docRanges(doc, body, widened).flatMap((range) => {
    const source = sources.get(range.threadId);
    if (source === undefined) return [];
    return [{
      threadId: range.threadId, from: range.from,
      to: source.end > source.start ? range.to : range.from,
      replace: source.replace, own: source.own,
    }];
  });
}

/**
 * Push the suggestions of one block into the review decoration plugin.
 *
 * @param view - Editor view to decorate.
 * @param body - Canonical block body the editor renders.
 * @param ranges - Suggestion ranges in raw-text code points.
 * @returns Nothing.
 */
export function flushSuggestions(
  view: EditorView,
  body: string,
  ranges: readonly SuggestionRawRange[],
): void {
  setSuggestions(view, suggestionPositions(view.state.doc, body, ranges));
}
