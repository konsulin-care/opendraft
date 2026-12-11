/**
 * Capture a Suggesting-mode edit as a raw-text suggestion.
 *
 * Suggesting mode never touches the ProseMirror document: the editor range and
 * the typed text are translated into a raw code-point splice on the block file.
 * Editor positions map to canonical body offsets through the source map, and
 * the body offsets shift by the block heading to land in the raw file. Typed
 * text is kept literal, so markdown characters are never escaped.
 */

import type { Mark, Node as PmNode } from '@milkdown/kit/prose/model';
import { captureAnchor, toCodePoints, utf16ToCp } from '@opendraft/review';
import type { CapturedAnchor } from '@opendraft/review';

import { buildSourceMap } from './source-map';

/** One Suggesting-mode edit, described in editor and raw-text terms. */
export interface CaptureEditInput {
  /** Editor document the range belongs to. */
  doc: PmNode;
  /** Canonical body markdown the document was parsed from. */
  body: string;
  /** Raw block file text, including the leading heading. */
  rawText: string;
  /** Inclusive editor position of the edit start. */
  from: number;
  /** Exclusive editor position of the edit end; equal to `from` on insert. */
  to: number;
  /** Text the edit inserts, kept literal. */
  text: string;
  /** Marks ProseMirror would apply to typed text, usually `state.storedMarks`. */
  storedMarks?: readonly Mark[] | null;
}

/** Raw code-point suggestion captured from an editor edit. */
export interface CapturedEdit extends CapturedAnchor {
  /** Literal replacement text of the suggestion. */
  replace: string;
}

/** Code-point offset of the leading block heading inside the raw text. */
function headingCp(rawText: string, body: string): number {
  return toCodePoints(rawText).length - toCodePoints(body).length;
}

/**
 * Whether stored marks keep a mark of the given type active.
 *
 * @param marks - Marks ProseMirror would apply to typed text.
 * @param name - Mark type name to look for.
 * @returns True when a mark of that type is active.
 */
function hasMark(
  marks: readonly Mark[] | null | undefined,
  name: string,
): boolean {
  return marks?.some((mark) => mark.type.name === name) ?? false;
}

/**
 * Shift an insertion that sits before a closing marker run past that run when
 * the active marks do not continue the marked text.
 *
 * @param rawText - Raw block file text.
 * @param offset - Code-point insertion offset in the raw text.
 * @param marks - Marks ProseMirror would apply to typed text.
 * @returns The adjusted code-point insertion offset.
 */
function adjustInsertion(
  rawText: string,
  offset: number,
  marks: readonly Mark[] | null | undefined,
): number {
  const marker = rawText[offset];
  if (marker !== '*' && marker !== '_') return offset;
  if (rawText[offset - 1] === marker) return offset;
  let run = 0;
  while (rawText[offset + run] === marker) run += 1;
  const continues = run >= 2 ? hasMark(marks, 'strong') : hasMark(marks, 'em');
  return continues ? offset : offset + run;
}

/**
 * Expand a non-empty raw range to cover every paragraph separator it touches.
 *
 * Editor ranges stop at paragraph boundaries, while the raw file stores the
 * boundary as a blank line. A range that cuts into that newline run grows to
 * the whole run so the suggestion carries the full separator.
 *
 * @param rawText - Raw block file text.
 * @param start - Inclusive code-point start offset.
 * @param end - Exclusive code-point end offset.
 * @returns The range widened to whole newline runs it intersects.
 */
function expandSeparators(
  rawText: string,
  start: number,
  end: number,
): { start: number; end: number } {
  if (start === end) return { start, end };
  const points = toCodePoints(rawText);
  let from = start;
  let to = end;
  let hasBreak = false;
  for (let i = from; i < to; i += 1) {
    if (points[i] === '\n') {
      hasBreak = true;
      break;
    }
  }
  if (!hasBreak) return { start, end };
  while (from > 0 && points[from - 1] === '\n') from -= 1;
  while (to < points.length && points[to] === '\n') to += 1;
  return { start: from, end: to };
}

/**
 * Map the canonical body range to a raw code-point range.
 *
 * @param input - Editor document, body markdown and editor range.
 * @param body - Canonical body markdown.
 * @returns Inclusive start and exclusive end in body code points.
 */
function bodyRange(
  input: CaptureEditInput,
  body: string,
): { start: number; end: number; insertion: boolean } {
  const map = buildSourceMap(input.doc, body);
  const size = toCodePoints(body).length;
  if (input.from === input.to) {
    const at = map.toMarkdown(input.from);
    if (at === null) return { start: size, end: size, insertion: true };
    const cp = utf16ToCp(body, at);
    return { start: cp, end: cp, insertion: true };
  }
  const startMd = map.toMarkdown(input.from);
  const lastMd = map.toMarkdown(input.to - 1);
  if (startMd === null || lastMd === null) {
    throw new Error('Edit range does not map to markdown source');
  }
  const char = body.codePointAt(lastMd) ?? 0;
  const endMd = lastMd + (char > 0xffff ? 2 : 1);
  return {
    start: utf16ToCp(body, startMd),
    end: utf16ToCp(body, endMd),
    insertion: false,
  };
}

/**
 * Capture an editor edit as a raw-text suggestion.
 *
 * @param input - Editor document, body and raw text, the edit range, the typed
 * text and the marks typed text would inherit.
 * @returns Raw code-point anchor, its `exact` text and the literal `replace`.
 * @throws When a non-empty range cannot be mapped to the markdown source.
 */
export function captureEdit(input: CaptureEditInput): CapturedEdit {
  const { body, rawText, text } = input;
  const shift = headingCp(rawText, body);
  const range = bodyRange(input, body);
  const start = range.insertion
    ? adjustInsertion(rawText, shift + range.start, input.storedMarks)
    : shift + range.start;
  const end = range.insertion ? start : shift + range.end;
  const widened = range.insertion
    ? { start, end }
    : expandSeparators(rawText, start, end);
  return { ...captureAnchor(rawText, widened.start, widened.end), replace: text };
}
