/**
 * Count open review threads per manuscript paragraph.
 *
 * The review margin shows one count bubble per paragraph instead of a card
 * per thread, so hundreds of threads stay fast to render. Only threads whose
 * folded state is still open are counted; resolved, accepted and rejected
 * threads are ignored.
 */

import { Decoration, DecorationSet } from '@milkdown/kit/prose/view';
import type { Node as PmNode } from '@milkdown/kit/prose/model';
import type { ThreadState } from '@opendraft/review';

/** Class of the margin count bubble rendered at a paragraph start. */
export const THREAD_COUNT_CLASS = 'od-thread-count';

/** Number of open threads shown at the start of a paragraph. */
export interface ParagraphThreadCount {
  /** Editor position of the paragraph start. */
  from: number;
  /** Number of open threads in the paragraph. */
  count: number;
}

/** A paragraph range in editor positions, in document order. */
export interface ParagraphRange {
  /** Inclusive start position of the paragraph content. */
  from: number;
  /** Inclusive end position of the paragraph content. */
  to: number;
}

/** A thread range that can contribute to a paragraph count. */
export interface CountableRange {
  /** Inclusive start position of the anchored text. */
  from: number;
  /** Exclusive end position; `from === to` is an insertion point. */
  to: number;
  /**
   * Folded thread state. Ranges without a state are treated as open, which
   * lets callers pass plain {@link ReviewRange} values.
   */
  state?: ThreadState;
}

/**
 * Test whether a thread range still counts as open.
 *
 * @param range - Thread range being tested.
 * @returns True when the range is open or carries no folded state.
 */
function isOpen(range: CountableRange): boolean {
  return range.state === undefined || range.state === 'open';
}

/**
 * Find the paragraph that contains an editor position.
 *
 * Paragraphs are expected in document order, so a binary search keeps the
 * lookup cheap when the document has many blocks.
 *
 * @param paragraphs - Paragraph ranges in document order.
 * @param pos - Editor position to locate.
 * @returns The paragraph index, or -1 when no paragraph contains the position.
 */
function paragraphAt(paragraphs: readonly ParagraphRange[], pos: number): number {
  let low = 0;
  let high = paragraphs.length - 1;
  while (low <= high) {
    const mid = (low + high) >> 1;
    const paragraph = paragraphs[mid]!;
    if (pos < paragraph.from) {
      high = mid - 1;
    } else if (pos > paragraph.to) {
      low = mid + 1;
    } else {
      return mid;
    }
  }
  return -1;
}

/**
 * Count open threads per paragraph.
 *
 * Every open range is assigned to the paragraph that contains its start
 * position. Paragraphs without open threads are absent from the map.
 *
 * @param ranges - Thread ranges with their folded state.
 * @param paragraphs - Paragraph ranges in document order.
 * @returns Map of paragraph index to the number of open threads.
 */
export function countOpenByParagraph(
  ranges: readonly CountableRange[],
  paragraphs: readonly ParagraphRange[],
): Map<number, number> {
  const counts = new Map<number, number>();
  for (const range of ranges) {
    if (!isOpen(range)) continue;
    const index = paragraphAt(paragraphs, range.from);
    if (index < 0) continue;
    counts.set(index, (counts.get(index) ?? 0) + 1);
  }
  return counts;
}

/**
 * Turn a paragraph count into a widget decoration at the paragraph start.
 *
 * The widget renders a small bubble carrying the count. The text and class
 * also live on the decoration spec so tests and the margin can read them
 * without touching the DOM.
 *
 * @param count - Paragraph position and number of open threads.
 * @returns Widget decoration for the count bubble.
 */
function toCountDecoration(count: ParagraphThreadCount): Decoration {
  const text = String(count.count);
  return Decoration.widget(
    count.from,
    () => {
      const span = document.createElement('span');
      span.className = THREAD_COUNT_CLASS;
      span.textContent = text;
      return span;
    },
    { class: THREAD_COUNT_CLASS, text, key: `od-thread-count-${count.from}` },
  );
}

/**
 * Build widget decorations for the paragraph thread counts.
 *
 * @param doc - Document the decorations belong to.
 * @param counts - Paragraph counts to draw.
 * @returns DecorationSet with one widget per paragraph, clamped to the doc.
 */
export function buildThreadCountDecorations(
  doc: PmNode,
  counts: ParagraphThreadCount[],
): DecorationSet {
  const size = doc.content.size;
  const decorations: Decoration[] = [];
  for (const count of counts) {
    if (count.count <= 0) continue;
    const from = Math.max(0, Math.min(count.from, size));
    decorations.push(toCountDecoration({ from, count: count.count }));
  }
  return DecorationSet.create(doc, decorations);
}
