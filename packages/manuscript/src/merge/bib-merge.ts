/**
 * Three-way merge for BibTeX files.
 *
 * BibTeX is merged per citekey. Entries are split on `@type{key,` boundaries
 * without a parser dependency, so different citekeys merge cleanly while a
 * citekey changed differently on both sides surfaces as one conflict hunk.
 */

import { mergeText } from './text-merge.js';
import type { MergedSegment, MergedText } from './types.js';
import { hunkId } from './types.js';

/** One bibliography entry, keeping its raw source text. */
interface BibEntry {
  key: string;
  text: string;
}

/** A split bibliography: leading text plus keyed entries. */
interface BibDocument {
  preamble: string;
  entries: BibEntry[];
}

/** The three sides of one merge unit, each nullable when absent. */
interface ThreeWay {
  base: string | null;
  remote: string | null;
  local: string | null;
}

/** Matches the start of a bibliography entry: `@type{key,`. */
const ENTRY_START = /^@([A-Za-z]+)\s*\{\s*([^,\s}]+)\s*,/gm;

/**
 * Split BibTeX text into a preamble and citekeyed entries.
 *
 * Entry text runs from its `@type{key,` boundary up to the next boundary, so
 * joining all pieces reproduces the input byte for byte.
 *
 * @param text File content, or null when the side has no file.
 * @returns The split document.
 */
function splitBib(text: string | null): BibDocument {
  if (text === null) return { preamble: '', entries: [] };
  const starts: { key: string; index: number }[] = [];
  for (const match of text.matchAll(ENTRY_START)) {
    if (match.index === undefined) continue;
    starts.push({ key: match[2], index: match.index });
  }
  if (starts.length === 0) return { preamble: text, entries: [] };
  const preamble = text.slice(0, starts[0].index);
  const entries = starts.map((start, position) => ({
    key: start.key,
    text: text.slice(start.index, starts[position + 1]?.index ?? text.length),
  }));
  return { preamble, entries };
}

/**
 * Look up an entry's raw text by citekey.
 *
 * @param doc Split bibliography document.
 * @param key Citekey to find.
 * @returns The entry text, or null when the key is absent.
 */
function entryText(doc: BibDocument, key: string): string | null {
  const entry = doc.entries.find((candidate) => candidate.key === key);
  return entry === undefined ? null : entry.text;
}

/**
 * Collect every citekey, preferring remote order and appending local-only keys.
 *
 * @param baseDoc Base document.
 * @param remoteDoc Remote document.
 * @param localDoc Local document.
 * @returns Keys in output order, without duplicates.
 */
function collectKeys(
  baseDoc: BibDocument,
  remoteDoc: BibDocument,
  localDoc: BibDocument,
): string[] {
  const order: string[] = [];
  const seen = new Set<string>();
  for (const doc of [remoteDoc, localDoc, baseDoc]) {
    for (const entry of doc.entries) {
      if (seen.has(entry.key)) continue;
      seen.add(entry.key);
      order.push(entry.key);
    }
  }
  return order;
}

/**
 * Merge the leading non-entry text of a bibliography.
 *
 * @param basePreamble Base preamble.
 * @param remotePreamble Remote preamble.
 * @param localPreamble Local preamble.
 * @returns The clean preamble, or null when both sides changed differently.
 */
function mergePreamble(
  basePreamble: string,
  remotePreamble: string,
  localPreamble: string,
): string | null {
  if (remotePreamble === localPreamble) return remotePreamble;
  if (localPreamble === basePreamble) return remotePreamble;
  if (remotePreamble === basePreamble) return localPreamble;
  return null;
}

/**
 * Append the merged result of one unit to the segment list.
 *
 * Identical changes on both sides and one-sided changes merge cleanly; two
 * different changes surface as a conflict hunk holding the three sides.
 *
 * @param segments Segment list to append to.
 * @param path Repository-relative file path.
 * @param sides Base, remote and local text, each null when absent.
 * @returns A promise that resolves once the segment is appended.
 */
async function pushUnit(
  segments: MergedSegment[],
  path: string,
  sides: ThreeWay,
): Promise<void> {
  const { base: baseText, remote: remoteText, local: localText } = sides;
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
    return;
  }
  if (clean !== null) segments.push({ kind: 'clean', text: clean });
}

/**
 * Merge the leading non-entry text into the segment list.
 *
 * @param segments Segment list to append to.
 * @param path Repository-relative file path.
 * @param sides Base, remote and local preamble text.
 * @returns A promise that resolves once the segment is appended.
 */
async function pushPreamble(
  segments: MergedSegment[],
  path: string,
  sides: ThreeWay,
): Promise<void> {
  const { base, remote, local } = sides;
  const preamble = mergePreamble(
    base ?? '',
    remote ?? '',
    local ?? '',
  );
  if (preamble === null) {
    await pushUnit(segments, path, sides);
  } else if (preamble !== '') {
    segments.push({ kind: 'clean', text: preamble });
  }
}

/**
 * Merge BibTeX files per citekey, preserving remote entry order.
 *
 * When any side is missing the merge falls back to the generic text merge.
 *
 * @param path Repository-relative file path.
 * @param base Common ancestor text, or null when absent.
 * @param remote Remote-side text, or null when deleted.
 * @param local Local-side text, or null when deleted.
 * @returns The merged text as clean and conflict segments.
 */
export async function mergeBib(
  path: string,
  base: string | null,
  remote: string | null,
  local: string | null,
): Promise<MergedText> {
  if (base === null || remote === null || local === null) {
    return mergeText(path, base, remote, local);
  }

  const baseDoc = splitBib(base);
  const remoteDoc = splitBib(remote);
  const localDoc = splitBib(local);
  const segments: MergedSegment[] = [];

  await pushPreamble(segments, path, {
    base: baseDoc.preamble,
    remote: remoteDoc.preamble,
    local: localDoc.preamble,
  });

  for (const key of collectKeys(baseDoc, remoteDoc, localDoc)) {
    await pushUnit(segments, path, {
      base: entryText(baseDoc, key),
      remote: entryText(remoteDoc, key),
      local: entryText(localDoc, key),
    });
  }

  if (segments.length === 0) segments.push({ kind: 'clean', text: '' });
  return { path, segments };
}
