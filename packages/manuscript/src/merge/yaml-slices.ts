/**
 * Split a YAML document into per-top-level-key source slices.
 *
 * A slice runs from the first line of a key (including comment lines directly
 * above it) to the start of the next key's slice. Text before the first key is
 * kept as a separate leading slice. Every slice keeps the original source
 * bytes, so merging can emit unchanged keys verbatim.
 */

import { isMap, isScalar, parseDocument } from 'yaml';

/** One top-level key with its raw source text and parsed value. */
export interface SliceEntry {
  /** Top-level key name. */
  key: string;
  /** Original source text of the slice, always ending with a newline. */
  text: string;
  /** Parsed value of the key. */
  value: unknown;
}

/** A YAML top-level mapping split into source slices. */
export interface SlicedMapping {
  /** Text before the first key's slice, e.g. header comments. */
  leading: string;
  /** One entry per top-level key, in source order. */
  entries: SliceEntry[];
}

/**
 * Compute the character offset where each line starts.
 *
 * @param text - Full source text.
 * @returns Line start offsets, one per line.
 */
function lineStarts(text: string): number[] {
  const starts = [0];
  for (let index = 0; index < text.length; index += 1) {
    if (text[index] === '\n') starts.push(index + 1);
  }
  return starts;
}

/**
 * Find the line index that contains a character offset.
 *
 * @param starts - Line start offsets from {@link lineStarts}.
 * @param offset - Character offset in the source.
 * @returns Zero-based line index.
 */
function lineAt(starts: number[], offset: number): number {
  let line = 0;
  while (line + 1 < starts.length && starts[line + 1] <= offset) line += 1;
  return line;
}

/**
 * Convert a parsed YAML node to its JavaScript value.
 *
 * @param node - Parsed node from the document.
 * @param doc - Parsed document the node belongs to.
 * @returns The JavaScript value, or null for an empty node.
 */
function nodeValue(node: unknown, doc: ReturnType<typeof parseDocument>): unknown {
  if (node === null || node === undefined) return null;
  const candidate = node as { toJS?: (document: unknown) => unknown };
  return typeof candidate.toJS === 'function' ? candidate.toJS(doc) : node;
}

/**
 * Split one side of a YAML merge into per-key source slices.
 *
 * Returns null when the text is present but unparsable, not a top-level
 * mapping, uses flow-style top-level braces, or has a non-string key; callers
 * then fall back to the plain text merge. A missing side (`null`) also yields
 * null. Empty or comment-only text yields an empty mapping with the text kept
 * as the leading slice.
 *
 * @param text - File content, or null when the side has no file.
 * @returns Source slices, or null when the text must not be merged by key.
 */
export function sliceMapping(text: string | null): SlicedMapping | null {
  if (text === null) return null;
  const doc = parseDocument(text);
  if (doc.errors.length > 0) return null;
  const contents = doc.contents;
  if (contents === null || contents === undefined) {
    return { leading: text, entries: [] };
  }
  if (!isMap(contents) || contents.flow === true) return null;

  const starts = lineStarts(text);
  const startsOffsets: number[] = [];
  const keys: string[] = [];
  const values: unknown[] = [];

  for (const item of contents.items) {
    if (!isScalar(item.key) || typeof item.key.value !== 'string') return null;
    const range = item.key.range;
    if (!range) return null;
    const offset = range[0];
    let line = lineAt(starts, offset);
    // Attach the comment block directly above the key to that key's slice.
    while (line > 0 && text[starts[line - 1]] === '#') line -= 1;
    startsOffsets.push(starts[line]);
    keys.push(item.key.value);
    values.push(nodeValue(item.value, doc));
  }

  const leading = startsOffsets.length === 0 ? text : text.slice(0, startsOffsets[0]);
  const entries: SliceEntry[] = keys.map((key, index) => {
    const begin = startsOffsets[index];
    const end = index + 1 < startsOffsets.length ? startsOffsets[index + 1] : text.length;
    let slice = text.slice(begin, end);
    if (!slice.endsWith('\n')) slice += '\n';
    return { key, text: slice, value: values[index] };
  });
  return { leading, entries };
}

/**
 * Compare two parsed YAML values for deep equality (JSON-like values).
 *
 * Object key order is ignored; arrays compare element by element.
 *
 * @param a - First value.
 * @param b - Second value.
 * @returns True when both values have the same content.
 */
export function deepEqual(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (a === null || b === null) return false;
  if (typeof a !== 'object' || typeof b !== 'object') return false;
  if (Array.isArray(a) || Array.isArray(b)) {
    if (!Array.isArray(a) || !Array.isArray(b) || a.length !== b.length) return false;
    return a.every((item, index) => deepEqual(item, b[index]));
  }
  const left = a as Record<string, unknown>;
  const right = b as Record<string, unknown>;
  const leftKeys = Object.keys(left);
  if (leftKeys.length !== Object.keys(right).length) return false;
  return leftKeys.every(
    (key) => Object.prototype.hasOwnProperty.call(right, key) && deepEqual(left[key], right[key]),
  );
}
