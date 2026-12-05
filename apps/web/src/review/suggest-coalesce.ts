/**
 * Coalesce a raw-text Suggesting-mode edit with the author's own draft items.
 *
 * Contiguous edits become one suggestion instead of a pile of one-character
 * items. An edit that touches an existing suggestion of the same author is
 * merged into that item; anything else becomes a new draft item. Offsets are
 * Unicode code points on the raw block file, matching `captureEdit`.
 */

import { cpSlice, toCodePoints } from '@opendraft/review';

/** Fields of a draft item that coalescing reads and patches. */
export interface CoalesceItem {
  /** Thread id, `<login>-<base36>`. */
  id: string;
  /** File path relative to the manuscript directory. */
  file?: string;
  /** Inclusive start offset in code points. */
  start?: number;
  /** Exclusive end offset in code points. */
  end?: number;
  /** Base text at `[start, end)`. */
  exact?: string;
  /** Up to 32 code points immediately before `start`. */
  prefix?: string;
  /** Up to 32 code points immediately after `end`. */
  suffix?: string;
  /** Presence marks the item as a suggestion. */
  replace?: string;
  /** Optional per-item base commit override. */
  base?: string;
}

/** A raw-text edit captured from the editor. */
export interface CoalesceEdit {
  /** Inclusive start offset in code points. */
  start: number;
  /** Exclusive end offset in code points. */
  end: number;
  /** Base text at `[start, end)`. */
  exact?: string;
  /** Up to 32 code points immediately before `start`. */
  prefix?: string;
  /** Up to 32 code points immediately after `end`. */
  suffix?: string;
  /** Literal replacement text; may be empty for a deletion. */
  replace: string;
  /** File path relative to the manuscript directory. */
  file?: string;
  /** Optional per-item base commit override. */
  base?: string;
}

/** Patch applied to an existing draft suggestion. */
export interface CoalescePatch {
  file?: string;
  start?: number;
  end?: number;
  exact?: string;
  prefix?: string;
  suffix?: string;
  replace?: string;
  base?: string;
}

/** Result of coalescing an edit. */
export type CoalesceResult =
  | {
      /** Discriminant for merging into an existing suggestion. */
      kind: 'update';
      /** Id of the suggestion to patch. */
      id: string;
      /** Only fields that actually changed. */
      patch: CoalescePatch;
    }
  | {
      /** Discriminant for a new draft item. */
      kind: 'add';
      /** Input for `addItem` on the draft store. */
      input: CoalescePatch;
    };

/** Length of a string in Unicode code points. */
function cpLength(text: string): number {
  return toCodePoints(text).length;
}

/** Whether the edit belongs to the author's own suggestion items. */
function isOwnSuggestion(item: CoalesceItem, login: string): boolean {
  return item.id.startsWith(`${login}-`) && typeof item.replace === 'string';
}

/** Whether an item is on the same file as the edit. */
function sameFile(item: CoalesceItem, edit: CoalesceEdit): boolean {
  return edit.file === undefined || item.file === edit.file;
}

/** Inclusive start offset of an item, defaulting to zero. */
function startOf(item: CoalesceItem): number {
  return item.start ?? 0;
}

/** Exclusive end offset of an item, defaulting to its start. */
function endOf(item: CoalesceItem): number {
  return item.end ?? startOf(item);
}

/** Gap between two code-point ranges; zero when they touch or overlap. */
function gapBetween(item: CoalesceItem, edit: CoalesceEdit): number {
  const itemStart = startOf(item);
  const itemEnd = endOf(item);
  return Math.max(0, itemStart - edit.end, edit.start - itemEnd);
}

/**
 * Reconstruct the union `exact` text from the item and the edit anchor.
 *
 * The edit anchor carries the base text of its own range, so any part of the
 * union outside the item range can be sliced from `edit.exact`.
 *
 * @param item - Existing suggestion being extended.
 * @param edit - New edit whose range touches the item.
 * @param start - Union start offset.
 * @param end - Union end offset.
 * @returns Base text at `[start, end)`.
 */
function mergeExact(
  item: CoalesceItem,
  edit: CoalesceEdit,
  start: number,
  end: number,
): string {
  if (edit.start === edit.end || start === end) {
    return item.exact ?? '';
  }
  const itemStart = item.start ?? start;
  const itemEnd = item.end ?? itemStart;
  const itemExact = item.exact ?? '';
  const leading =
    start < itemStart
      ? cpSlice(edit.exact ?? '', 0, Math.min(itemStart, end) - start)
      : '';
  const trailingOffset = Math.max(0, itemEnd - edit.start);
  const trailing =
    end > itemEnd
      ? cpSlice(edit.exact ?? '', trailingOffset, cpLength(edit.exact ?? ''))
      : '';
  return leading + itemExact + trailing;
}

/**
 * Merge the replacement text of an insertion into an existing suggestion.
 *
 * @param item - Existing suggestion being extended.
 * @param edit - Insertion edit whose point touches the item.
 * @returns The extended replacement text.
 */
function mergeInsertion(item: CoalesceItem, edit: CoalesceEdit): string {
  const itemReplace = item.replace ?? '';
  const itemStart = startOf(item);
  const itemEnd = endOf(item);
  if (edit.start <= itemStart) return edit.replace + itemReplace;
  if (edit.start >= itemEnd) return itemReplace + edit.replace;
  const at = Math.min(edit.start - itemStart, cpLength(itemReplace));
  return (
    cpSlice(itemReplace, 0, at) +
    edit.replace +
    cpSlice(itemReplace, at, cpLength(itemReplace))
  );
}

/**
 * Merge a deletion or replacement with an existing suggestion.
 *
 * Overlapping base ranges are composed so the later edit wins on the overlap
 * while the untouched parts of the earlier suggestion stay in place.
 *
 * @param item - Existing suggestion being extended.
 * @param edit - New edit whose range touches the item.
 * @returns The composed replacement text.
 */
function mergeReplacement(item: CoalesceItem, edit: CoalesceEdit): string {
  const itemStart = startOf(item);
  const itemEnd = endOf(item);
  const itemReplace = item.replace ?? '';

  if (edit.start <= itemStart && edit.end >= itemEnd) {
    return edit.replace;
  }

  if (edit.start >= itemStart && edit.end <= itemEnd) {
    const before = cpSlice(itemReplace, 0, edit.start - itemStart);
    const after = cpSlice(
      itemReplace,
      edit.end - itemStart,
      cpLength(itemReplace),
    );
    return before + edit.replace + after;
  }

  if (edit.start < itemStart) {
    const overlap = Math.max(0, edit.end - itemStart);
    const tail = cpSlice(itemReplace, overlap, cpLength(itemReplace));
    return edit.replace + tail;
  }

  const overlap = Math.max(0, itemEnd - edit.start);
  const head = cpSlice(
    itemReplace,
    0,
    Math.max(0, cpLength(itemReplace) - overlap),
  );
  return head + edit.replace;
}

/** Compose the replacement text for a touching edit. */
function mergeReplace(item: CoalesceItem, edit: CoalesceEdit): string {
  return edit.start === edit.end
    ? mergeInsertion(item, edit)
    : mergeReplacement(item, edit);
}

/** Input for a brand-new draft item, field for field from the edit. */
function newItemInput(edit: CoalesceEdit): CoalescePatch {
  return {
    file: edit.file,
    start: edit.start,
    end: edit.end,
    exact: edit.exact,
    prefix: edit.prefix,
    suffix: edit.suffix,
    replace: edit.replace,
    base: edit.base,
  };
}

/** Build the minimal patch turning an existing suggestion into the merged one. */
function buildPatch(item: CoalesceItem, edit: CoalesceEdit): CoalescePatch {
  const itemStart = item.start ?? edit.start;
  const itemEnd = item.end ?? itemStart;
  const start = Math.min(itemStart, edit.start);
  const end = Math.max(itemEnd, edit.end);
  const exact = mergeExact(item, edit, start, end);
  const replace = mergeReplace(item, edit);

  const patch: CoalescePatch = {};
  if (start !== itemStart) {
    patch.start = start;
    patch.prefix = edit.prefix;
  }
  if (end !== itemEnd) {
    patch.end = end;
    patch.suffix = edit.suffix;
  }
  if (exact !== (item.exact ?? '')) patch.exact = exact;
  if (replace !== (item.replace ?? '')) patch.replace = replace;
  if (edit.file !== undefined && edit.file !== item.file) patch.file = edit.file;
  if (edit.base !== undefined && edit.base !== item.base) patch.base = edit.base;
  return patch;
}

/** Find the author's own suggestion that the edit touches, if any. */
function findCandidate(
  draftItems: readonly CoalesceItem[],
  login: string,
  edit: CoalesceEdit,
): CoalesceItem | undefined {
  return draftItems
    .filter((item) => isOwnSuggestion(item, login) && sameFile(item, edit))
    .map((item) => ({ item, gap: gapBetween(item, edit) }))
    .filter((entry) => entry.gap === 0)
    .sort((a, b) => a.gap - b.gap)[0]?.item;
}

/**
 * Coalesce one raw-text edit with the author's own draft suggestions.
 *
 * Editing next to or across an own suggestion extends that suggestion;
 * an edit away from every own suggestion becomes a new item.
 *
 * @param draftItems - Current draft items, including other authors' items.
 * @param login - Author whose suggestions may be extended.
 * @param edit - Captured raw-text edit with its replacement text.
 * @returns Either a patch for an existing suggestion or a new item input.
 */
export function coalesceEdit(
  draftItems: readonly CoalesceItem[],
  login: string,
  edit: CoalesceEdit,
): CoalesceResult {
  const candidate = findCandidate(draftItems, login, edit);
  if (candidate === undefined) {
    return { kind: 'add', input: newItemInput(edit) };
  }
  return {
    kind: 'update',
    id: candidate.id,
    patch: buildPatch(candidate, edit),
  };
}
