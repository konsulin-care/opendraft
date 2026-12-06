/**
 * Plan the flush of tracked Suggesting-mode changes into draft items.
 *
 * Tracked changes live in editor positions from the block's base document. The
 * review store needs raw code-point anchors on the block file, so this module
 * translates each change with `captureEdit` and reconciles the result with the
 * viewer's own open draft suggestions. The result is a list of store
 * operations (add, update, remove) that mirrors the current tracked changes.
 */

import type { Node as PmNode } from '@milkdown/kit/prose/model';

import type { CoalesceItem } from './suggest-coalesce';
import { captureEdit } from './suggest-capture';

/** One tracked change, described in base-document positions. */
export interface FlushChange {
  /** Range start in the base document. */
  fromA: number;
  /** Range end in the base document; equal to `fromA` on a pure insertion. */
  toA: number;
  /** Literal text the change added, empty on a pure deletion. */
  insertedText: string;
}

/** Raw-text fields of a suggestion draft item. */
export interface FlushFields {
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
  /** Literal replacement text; may be empty for a deletion. */
  replace?: string;
}

/** Operation that adds a new suggestion draft item. */
export interface FlushAddOp {
  /** Discriminant for a new draft item. */
  kind: 'add';
  /** Input for `addItem` on the draft store. */
  input: FlushFields;
}

/** Operation that patches an existing suggestion draft item. */
export interface FlushUpdateOp {
  /** Discriminant for patching an existing suggestion. */
  kind: 'update';
  /** Id of the suggestion to patch. */
  id: string;
  /** Only fields that actually changed. */
  patch: FlushFields;
}

/** Operation that drops a suggestion draft item without a tracked change. */
export interface FlushRemoveOp {
  /** Discriminant for dropping a suggestion. */
  kind: 'remove';
  /** Id of the suggestion to drop. */
  id: string;
}

/** One store operation produced by {@link planSuggestionFlush}. */
export type SuggestionFlushOp = FlushAddOp | FlushUpdateOp | FlushRemoveOp;

/** Inputs of {@link planSuggestionFlush}. */
export interface PlanSuggestionFlushInput {
  /** Base document the tracked changes start from. */
  baseDoc: PmNode;
  /** Canonical body markdown the base document was parsed from. */
  body: string;
  /** Raw block file text, including the leading heading. */
  rawText: string;
  /** File path relative to the manuscript directory. */
  file: string;
  /** Tracked changes from the base document to the current document. */
  changes: readonly FlushChange[];
  /** The viewer's own open draft items. */
  ownItems: readonly CoalesceItem[];
}

/** Everything needed to map one tracked change onto the raw file. */
interface FlushContext {
  baseDoc: PmNode;
  body: string;
  rawText: string;
  file: string;
}

/** Raw range of a captured change, kept non-optional for matching. */
interface CapturedFlush {
  start: number;
  end: number;
  fields: FlushFields;
}

/** Query used to find the own item a captured change belongs to. */
interface MatchQuery {
  ownItems: readonly CoalesceItem[];
  used: ReadonlySet<number>;
  file: string;
  start: number;
  end: number;
}

/** Inclusive start offset of an item, defaulting to zero. */
function startOf(item: CoalesceItem): number {
  return item.start ?? 0;
}

/** Exclusive end offset of an item, defaulting to its start. */
function endOf(item: CoalesceItem): number {
  return item.end ?? startOf(item);
}

/** Whether an item belongs to the given file. */
function sameFile(item: CoalesceItem, file: string): boolean {
  return item.file === undefined || item.file === file;
}

/** Whether two code-point ranges overlap or touch. */
function touches(start: number, end: number, item: CoalesceItem): boolean {
  return startOf(item) <= end && start <= endOf(item);
}

/**
 * Find the first unused own item whose raw range overlaps or touches a range.
 *
 * @param query - Own items, used indices, file and the range to match.
 * @returns Index of the matched item, or null when none matches.
 */
function findMatch(query: MatchQuery): number | null {
  const { ownItems, used, file, start, end } = query;
  for (let index = 0; index < ownItems.length; index += 1) {
    if (used.has(index)) continue;
    const item = ownItems[index]!;
    if (sameFile(item, file) && touches(start, end, item)) return index;
  }
  return null;
}

/**
 * Collect only the fields of `desired` that differ from the existing item.
 *
 * @param item - Existing draft item.
 * @param desired - Raw-text fields the tracked change produced.
 * @returns A patch holding changed fields; empty when nothing changed.
 */
function diff(item: CoalesceItem, desired: FlushFields): FlushFields {
  const patch: FlushFields = {};
  if (item.start !== desired.start) patch.start = desired.start;
  if (item.end !== desired.end) patch.end = desired.end;
  if (item.exact !== desired.exact) patch.exact = desired.exact;
  if (item.prefix !== desired.prefix) patch.prefix = desired.prefix;
  if (item.suffix !== desired.suffix) patch.suffix = desired.suffix;
  if (item.replace !== desired.replace) patch.replace = desired.replace;
  return patch;
}

/**
 * Capture one tracked change against the base document.
 *
 * @param change - Tracked change in base-document positions.
 * @param context - Base document, body, raw text and file.
 * @returns Raw range and fields, or null when `captureEdit` throws.
 */
function captureChange(
  change: FlushChange,
  context: FlushContext,
): CapturedFlush | null {
  try {
    const captured = captureEdit({
      doc: context.baseDoc,
      body: context.body,
      rawText: context.rawText,
      from: change.fromA,
      to: change.toA,
      text: change.insertedText,
      storedMarks: null,
    });
    return {
      start: captured.start,
      end: captured.end,
      fields: {
        file: context.file,
        start: captured.start,
        end: captured.end,
        exact: captured.exact,
        prefix: captured.prefix,
        suffix: captured.suffix,
        replace: captured.replace,
      },
    };
  } catch {
    return null;
  }
}

/**
 * Count the merged changes of one tracked change list.
 *
 * One contiguous edit reaches the flush as several change set hunks, so
 * abutting changes fold into a single change spanning the whole edit.
 *
 * @param changes - Tracked changes in document order.
 * @returns One change per contiguous run.
 */
function mergeChanges(changes: readonly FlushChange[]): FlushChange[] {
  const merged: FlushChange[] = [];
  for (const change of changes) {
    const last = merged[merged.length - 1];
    if (last === undefined || change.fromA !== last.toA) {
      merged.push({ ...change });
      continue;
    }
    last.toA = change.toA;
    last.insertedText += change.insertedText;
  }
  return merged;
}

/**
 * Translate tracked changes into draft-store operations.
 *
 * Each change becomes a raw anchor through `captureEdit`. A change that cannot
 * be captured (for example a range outside the markdown source) is skipped. A
 * captured change that touches an own item patches only its differing fields;
 * an unmatched change adds a new item, and an own item with no tracked change
 * is removed.
 *
 * @param input - Base document, body, raw text, file, changes and own items.
 * @returns Store operations to apply to the review draft.
 */
export function planSuggestionFlush(
  input: PlanSuggestionFlushInput,
): SuggestionFlushOp[] {
  const { baseDoc, body, rawText, file, changes, ownItems } = input;
  const context: FlushContext = { baseDoc, body, rawText, file };
  const ops: SuggestionFlushOp[] = [];
  const used = new Set<number>();
  const matchedIds = new Set<string>();

  for (const change of mergeChanges(changes)) {
    const captured = captureChange(change, context);
    if (!captured) continue;
    const index = findMatch({
      ownItems,
      used,
      file,
      start: captured.start,
      end: captured.end,
    });
    if (index === null) {
      ops.push({ kind: 'add', input: captured.fields });
      continue;
    }
    used.add(index);
    const item = ownItems[index]!;
    matchedIds.add(item.id);
    const patch = diff(item, captured.fields);
    if (Object.keys(patch).length > 0) {
      ops.push({ kind: 'update', id: item.id, patch });
    }
  }

  for (const item of ownItems) {
    if (sameFile(item, file) && !matchedIds.has(item.id)) {
      ops.push({ kind: 'remove', id: item.id });
    }
  }

  return ops;
}
