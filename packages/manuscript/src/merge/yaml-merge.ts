/**
 * Three-way merge for YAML files.
 *
 * YAML documents are merged per top-level key. Changes to different keys stay
 * clean, while a key changed differently on both sides surfaces as one
 * conflict hunk whose sides are that key's YAML text.
 */

import { parse, stringify } from 'yaml';
import { mergeText } from './text-merge.js';
import type { MergedSegment, MergedText } from './types.js';
import { hunkId } from './types.js';

/** One parsed top-level mapping, in source key order. */
interface YamlMapping {
  keys: string[];
  values: Map<string, unknown>;
}

/**
 * Parse one side of a YAML merge as a top-level mapping.
 *
 * @param text File content, or null when the side has no file.
 * @returns The mapping, or null when the text is missing, unparsable or not a
 *   mapping.
 */
function parseMapping(text: string | null): YamlMapping | null {
  if (text === null) return null;
  let value: unknown;
  try {
    value = parse(text);
  } catch {
    return null;
  }
  if (value === null || value === undefined) {
    return { keys: [], values: new Map() };
  }
  if (typeof value !== 'object' || Array.isArray(value)) return null;
  const record = value as Record<string, unknown>;
  return { keys: Object.keys(record), values: new Map(Object.entries(record)) };
}

/**
 * Render one top-level key and its value as standalone YAML text.
 *
 * @param mapping Parsed mapping.
 * @param key Top-level key to render.
 * @returns The single-key YAML text, or null when the key is absent.
 */
function keyText(mapping: YamlMapping, key: string): string | null {
  if (!mapping.values.has(key)) return null;
  return stringify({ [key]: mapping.values.get(key) });
}

/**
 * Collect every top-level key, preferring remote order.
 *
 * @param baseMap Base mapping.
 * @param remoteMap Remote mapping.
 * @param localMap Local mapping.
 * @returns Keys in output order, without duplicates.
 */
function collectKeys(
  baseMap: YamlMapping,
  remoteMap: YamlMapping,
  localMap: YamlMapping,
): string[] {
  const order: string[] = [];
  const seen = new Set<string>();
  for (const key of [...remoteMap.keys, ...localMap.keys, ...baseMap.keys]) {
    if (seen.has(key)) continue;
    seen.add(key);
    order.push(key);
  }
  return order;
}

/**
 * Merge YAML files per top-level key, preserving remote key order.
 *
 * When any side is missing, unparsable or not a top-level mapping, the merge
 * falls back to the generic text merge.
 *
 * @param path Repository-relative file path.
 * @param base Common ancestor text, or null when absent.
 * @param remote Remote-side text, or null when deleted.
 * @param local Local-side text, or null when deleted.
 * @returns The merged text as clean and conflict segments.
 */
export async function mergeYaml(
  path: string,
  base: string | null,
  remote: string | null,
  local: string | null,
): Promise<MergedText> {
  const baseMap = parseMapping(base);
  const remoteMap = parseMapping(remote);
  const localMap = parseMapping(local);
  if (baseMap === null || remoteMap === null || localMap === null) {
    return mergeText(path, base, remote, local);
  }

  const segments: MergedSegment[] = [];
  const order = collectKeys(baseMap, remoteMap, localMap);
  for (const key of order) {
    const baseText = keyText(baseMap, key);
    const remoteText = keyText(remoteMap, key);
    const localText = keyText(localMap, key);

    let clean: string | null;
    if (remoteText === localText) {
      clean = remoteText;
    } else if (localText === baseText) {
      clean = remoteText;
    } else if (remoteText === baseText) {
      clean = localText;
    } else {
      segments.push({
        kind: 'conflict',
        hunk: {
          id: await hunkId(path, baseText, localText, remoteText),
          path,
          base: baseText,
          local: localText,
          remote: remoteText,
        },
      });
      continue;
    }
    if (clean !== null) segments.push({ kind: 'clean', text: clean });
  }

  if (segments.length === 0) segments.push({ kind: 'clean', text: '' });
  return { path, segments };
}
