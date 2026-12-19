/**
 * Three-way merge for YAML files.
 *
 * YAML documents are merged per top-level key, emitting each side's original
 * source text. Changes to different keys stay clean, while a key changed
 * differently on both sides surfaces as one conflict hunk whose sides are that
 * key's raw YAML text.
 */

import { mergeText } from './text-merge.js';
import type { ConflictHunk, MergedSegment, MergedText } from './types.js';
import { hunkId } from './types.js';
import { deepEqual, sliceMapping } from './yaml-slices.js';
import type { SliceEntry, SlicedMapping } from './yaml-slices.js';

/**
 * Look up a top-level key's slice entry.
 *
 * @param mapping - Parsed mapping side.
 * @param key - Top-level key name.
 * @returns The entry, or undefined when the key is absent.
 */
function entryOf(mapping: SlicedMapping, key: string): SliceEntry | undefined {
  return mapping.entries.find((entry) => entry.key === key);
}

/**
 * Collect every top-level key, preferring remote order.
 *
 * @param maps - Mapping sides in priority order: remote, local, base.
 * @returns Keys in output order, without duplicates.
 */
function collectKeys(...maps: SlicedMapping[]): string[] {
  const order: string[] = [];
  const seen = new Set<string>();
  for (const mapping of maps) {
    for (const entry of mapping.entries) {
      if (seen.has(entry.key)) continue;
      seen.add(entry.key);
      order.push(entry.key);
    }
  }
  return order;
}

/**
 * Merge the leading slice before the first key.
 *
 * Taken from remote unless only local changed it.
 *
 * @param base - Base leading text.
 * @param remote - Remote leading text.
 * @param local - Local leading text.
 * @returns The merged leading text.
 */
function mergeLeading(base: string, remote: string, local: string): string {
  if (remote === local) return remote;
  if (local === base) return remote;
  if (remote === base) return local;
  return remote;
}

/** Outcome of merging one top-level key. */
type KeyOutcome =
  | { kind: 'clean'; text: string | null }
  | { kind: 'conflict'; sides: { base: string | null; local: string | null; remote: string | null } };

/**
 * Decide the merge outcome for one top-level key by comparing raw slices.
 *
 * @param baseEntry - Base slice entry, or undefined when the key is absent.
 * @param remoteEntry - Remote slice entry, or undefined when absent.
 * @param localEntry - Local slice entry, or undefined when absent.
 * @returns Clean raw text, or the conflicting raw sides.
 */
function decideKey(
  baseEntry: SliceEntry | undefined,
  remoteEntry: SliceEntry | undefined,
  localEntry: SliceEntry | undefined,
): KeyOutcome {
  const base = baseEntry?.text ?? null;
  const remote = remoteEntry?.text ?? null;
  const local = localEntry?.text ?? null;
  if (remote === local || local === base) return { kind: 'clean', text: remote };
  if (remote === base) return { kind: 'clean', text: local };
  if (remoteEntry && localEntry && deepEqual(remoteEntry.value, localEntry.value)) {
    return { kind: 'clean', text: remote };
  }
  return { kind: 'conflict', sides: { base, local, remote } };
}

/**
 * Build the conflict hunk for one disagreeing YAML key.
 *
 * @param path - Repository-relative file path.
 * @param sides - Raw base, local and remote key slices.
 * @returns The conflict hunk with raw side text.
 */
async function conflictHunk(
  path: string,
  sides: { base: string | null; local: string | null; remote: string | null },
): Promise<ConflictHunk> {
  return {
    id: await hunkId(path, sides.base, sides.local, sides.remote),
    path,
    base: sides.base,
    local: sides.local,
    remote: sides.remote,
  };
}

/**
 * Merge YAML files per top-level key, preserving original key text and remote
 * key order.
 *
 * When any side is missing, unparsable, not a top-level mapping, flow style or
 * has a non-string key, the merge falls back to the generic text merge.
 *
 * @param path - Repository-relative file path.
 * @param base - Common ancestor text, or null when absent.
 * @param remote - Remote-side text, or null when deleted.
 * @param local - Local-side text, or null when deleted.
 * @returns The merged text as clean and conflict segments.
 */
export async function mergeYaml(
  path: string,
  base: string | null,
  remote: string | null,
  local: string | null,
): Promise<MergedText> {
  const baseMap = sliceMapping(base);
  const remoteMap = sliceMapping(remote);
  const localMap = sliceMapping(local);
  if (baseMap === null || remoteMap === null || localMap === null) {
    return mergeText(path, base, remote, local);
  }

  const segments: MergedSegment[] = [];
  const leading = mergeLeading(baseMap.leading, remoteMap.leading, localMap.leading);
  if (leading !== '') segments.push({ kind: 'clean', text: leading });

  for (const key of collectKeys(remoteMap, localMap, baseMap)) {
    const outcome = decideKey(
      entryOf(baseMap, key),
      entryOf(remoteMap, key),
      entryOf(localMap, key),
    );
    if (outcome.kind === 'conflict') {
      segments.push({ kind: 'conflict', hunk: await conflictHunk(path, outcome.sides) });
      continue;
    }
    if (outcome.text !== null) segments.push({ kind: 'clean', text: outcome.text });
  }

  if (segments.length === 0) segments.push({ kind: 'clean', text: '' });
  return { path, segments };
}
