/**
 * Map editor positions to markdown source offsets for review anchors.
 *
 * Review items are anchored in the raw markdown text, while the editor works
 * with ProseMirror positions. The mapping walks the document's text nodes in
 * order and matches each character forward in the markdown from a cursor,
 * stepping over markup characters and backslash escapes on the way. Inline
 * hard breaks map to the newline they serialize to.
 */

import type { Node as PmNode } from '@milkdown/kit/prose/model';

/** Bidirectional mapping between editor positions and markdown offsets. */
export interface SourceMap {
  /**
   * Map an editor position to a markdown UTF-16 offset.
   *
   * @param pos - ProseMirror position in the mapped document.
   * @returns The matching markdown offset, or null when nothing maps.
   */
  toMarkdown(pos: number): number | null;
  /**
   * Map a markdown UTF-16 offset to an editor position.
   *
   * @param offset - Offset into the mapped markdown string.
   * @returns The matching editor position, or null when the offset is markup.
   */
  toDoc(offset: number): number | null;
}

/** A single matched character: its editor position and markdown offset. */
interface Anchor {
  docPos: number;
  mdOffset: number;
}

/** Character seen at a markdown cursor after resolving backslash escapes. */
interface MarkdownStep {
  char: string;
  offset: number;
  next: number;
}

/**
 * Read the effective character at a markdown cursor.
 *
 * A backslash escapes the following character, so `\*` reads as `*` at the
 * offset of the asterisk and consumes both characters.
 *
 * @param markdown - Markdown source being scanned.
 * @param cursor - Current cursor index.
 * @returns The effective character, its offset, and the next cursor.
 */
function step(markdown: string, cursor: number): MarkdownStep {
  const raw = markdown[cursor];
  if (raw === '\\' && cursor + 1 < markdown.length) {
    return { char: markdown[cursor + 1]!, offset: cursor + 1, next: cursor + 2 };
  }
  return { char: raw!, offset: cursor, next: cursor + 1 };
}

/**
 * Advance a cursor to the next occurrence of a character, skipping markup.
 *
 * @param markdown - Markdown source being scanned.
 * @param cursor - Cursor to start from.
 * @param target - Character to find.
 * @returns Offset of the match, or -1 when the markdown is exhausted.
 */
function findChar(markdown: string, cursor: number, target: string): number {
  let index = cursor;
  while (index < markdown.length) {
    const current = step(markdown, index);
    if (current.char === target) return current.offset;
    index = current.next;
  }
  return -1;
}

/**
 * Offset just after the match returned by {@link findChar}.
 *
 * @param markdown - Markdown source being scanned.
 * @param cursor - Cursor to start from.
 * @param target - Character to find.
 * @returns Offset after the match, or -1 when not found.
 */
function afterChar(markdown: string, cursor: number, target: string): number {
  let index = cursor;
  while (index < markdown.length) {
    const current = step(markdown, index);
    if (current.char === target) return current.next;
    index = current.next;
  }
  return -1;
}

/**
 * Whether a node is an inline hard break.
 *
 * @param node - ProseMirror node to inspect.
 * @returns True for hard break node types.
 */
function isHardBreak(node: PmNode): boolean {
  return /hard[-_]?break/i.test(node.type.name);
}

/**
 * Collect anchors by walking the document text nodes in order.
 *
 * @param doc - Document whose text is matched.
 * @param markdown - Markdown source the document serializes to.
 * @returns Anchors ordered by editor position.
 */
function collectAnchors(doc: PmNode, markdown: string): Anchor[] {
  const anchors: Anchor[] = [];
  let cursor = 0;
  doc.descendants((node, pos) => {
    if (node.isText) {
      const text = node.text ?? '';
      for (let i = 0; i < text.length; i += 1) {
        const char = text[i]!;
        const offset = findChar(markdown, cursor, char);
        if (offset < 0) continue;
        anchors.push({ docPos: pos + i, mdOffset: offset });
        cursor = afterChar(markdown, cursor, char);
      }
      return true;
    }
    if (isHardBreak(node)) {
      const offset = findChar(markdown, cursor, '\n');
      if (offset >= 0) {
        anchors.push({ docPos: pos, mdOffset: offset });
        cursor = afterChar(markdown, cursor, '\n');
      }
    }
    return true;
  });
  return anchors;
}

/**
 * Index of the last anchor whose editor position is at most `pos`.
 *
 * @param anchors - Anchors ordered by editor position.
 * @param pos - Editor position to search for.
 * @returns The anchor index, or -1 when every anchor is later.
 */
function lastAtOrBefore(anchors: Anchor[], pos: number): number {
  let low = 0;
  let high = anchors.length - 1;
  let found = -1;
  while (low <= high) {
    const mid = (low + high) >> 1;
    if (anchors[mid]!.docPos <= pos) {
      found = mid;
      low = mid + 1;
    } else {
      high = mid - 1;
    }
  }
  return found;
}

/**
 * Build the bidirectional source map for a mounted editor document.
 *
 * @param doc - ProseMirror document to map.
 * @param markdown - Markdown source the document was parsed from.
 * @returns Mapping functions between editor positions and markdown offsets.
 */
export function buildSourceMap(doc: PmNode, markdown: string): SourceMap {
  const anchors = collectAnchors(doc, markdown);
  const byOffset = new Map<number, number>();
  for (const anchor of anchors) byOffset.set(anchor.mdOffset, anchor.docPos);

  return {
    toMarkdown(pos: number): number | null {
      const index = lastAtOrBefore(anchors, pos);
      if (index < 0) return null;
      const anchor = anchors[index]!;
      if (anchor.docPos === pos) return anchor.mdOffset;
      const next = anchors[index + 1];
      if (next && next.mdOffset === anchor.mdOffset) return anchor.mdOffset;
      const candidate = anchor.mdOffset + (pos - anchor.docPos);
      return Math.min(candidate, markdown.length);
    },
    toDoc(offset: number): number | null {
      return byOffset.get(offset) ?? null;
    },
  };
}
