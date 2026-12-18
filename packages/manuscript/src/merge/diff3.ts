/**
 * Generic three-way (diff3) merge over token arrays.
 *
 * The merge computes an LCS-based diff between the base and each side, then
 * groups overlapping changes. Non-overlapping changes are emitted as clean
 * segments; regions changed differently on both sides become conflict
 * segments carrying the base, remote and local tokens.
 */

/** Origin of a clean three-way merge segment. */
export type Diff3Origin = 'base' | 'local' | 'remote' | 'both';

/** One three-way merge segment. */
export type Diff3Segment<T> =
  | { kind: 'clean'; tokens: T[]; origin?: Diff3Origin }
  | { kind: 'conflict'; base: T[]; remote: T[]; local: T[] };

/** A single-side change: base range replaced by a side range. */
interface Change {
  baseStart: number;
  baseEnd: number;
  sideStart: number;
  sideEnd: number;
}

/** Matched index pair from an LCS computation. */
type MatchPair = [base: number, side: number];

/** Equality predicate for tokens. */
type Equality<T> = (a: T, b: T) => boolean;

/**
 * Compare two token slices element-wise.
 *
 * @param a First slice.
 * @param b Second slice.
 * @param eq Equality predicate.
 * @returns True when both slices have equal length and equal tokens.
 */
function slicesEqual<T>(a: T[], b: T[], eq: Equality<T>): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i += 1) {
    if (!eq(a[i], b[i])) return false;
  }
  return true;
}

/**
 * Compute the longest common subsequence matches between two token arrays.
 *
 * @param base Base tokens.
 * @param side Side tokens.
 * @param eq Equality predicate.
 * @returns Increasing pairs of matched base/side indices.
 */
function lcsPairs<T>(base: T[], side: T[], eq: Equality<T>): MatchPair[] {
  const n = base.length;
  const m = side.length;
  if (n === 0 || m === 0) return [];
  const width = m + 1;
  const dp = new Uint32Array((n + 1) * width);
  for (let i = n - 1; i >= 0; i -= 1) {
    for (let j = m - 1; j >= 0; j -= 1) {
      const here = i * width + j;
      if (eq(base[i], side[j])) {
        dp[here] = dp[(i + 1) * width + (j + 1)] + 1;
      } else {
        const down = dp[(i + 1) * width + j];
        const right = dp[i * width + (j + 1)];
        dp[here] = down >= right ? down : right;
      }
    }
  }
  const pairs: MatchPair[] = [];
  let i = 0;
  let j = 0;
  while (i < n && j < m) {
    if (eq(base[i], side[j])) {
      pairs.push([i, j]);
      i += 1;
      j += 1;
    } else if (dp[(i + 1) * width + j] >= dp[i * width + (j + 1)]) {
      i += 1;
    } else {
      j += 1;
    }
  }
  return pairs;
}

/**
 * Derive the non-matching regions between base and one side.
 *
 * @param base Base tokens.
 * @param side Side tokens.
 * @param eq Equality predicate.
 * @returns Changes in ascending base order.
 */
function diffSide<T>(base: T[], side: T[], eq: Equality<T>): Change[] {
  const pairs = lcsPairs(base, side, eq);
  const changes: Change[] = [];
  let bi = 0;
  let si = 0;
  for (const [i, j] of pairs) {
    if (i > bi || j > si) {
      changes.push({ baseStart: bi, baseEnd: i, sideStart: si, sideEnd: j });
    }
    bi = i + 1;
    si = j + 1;
  }
  if (bi < base.length || si < side.length) {
    changes.push({
      baseStart: bi,
      baseEnd: base.length,
      sideStart: si,
      sideEnd: side.length,
    });
  }
  return changes;
}

/** A tagged change plus the side it came from. */
interface TaggedChange extends Change {
  side: 'remote' | 'local';
}

/** A grouped region where at least one side changed the base. */
interface ChangeGroup {
  baseStart: number;
  baseEnd: number;
  remoteStart: number;
  remoteEnd: number;
  localStart: number;
  localEnd: number;
  hasRemote: boolean;
  hasLocal: boolean;
}

/**
 * Group changes that touch the same base region.
 *
 * Two changes join a group when they overlap, or when both are insertions at
 * the same base position.
 *
 * @param changes Tagged changes sorted by base start.
 * @returns Groups in ascending base order.
 */
function groupChanges(changes: TaggedChange[]): ChangeGroup[] {
  const groups: ChangeGroup[] = [];
  for (const change of changes) {
    const current = groups[groups.length - 1];
    const joins =
      current !== undefined &&
      (change.baseStart < current.baseEnd ||
        change.baseStart === current.baseStart);
    if (!joins) {
      groups.push({
        baseStart: change.baseStart,
        baseEnd: change.baseEnd,
        remoteStart: change.sideStart,
        remoteEnd: change.sideEnd,
        localStart: change.sideStart,
        localEnd: change.sideEnd,
        hasRemote: change.side === 'remote',
        hasLocal: change.side === 'local',
      });
      continue;
    }
    current.baseEnd = Math.max(current.baseEnd, change.baseEnd);
    if (change.side === 'remote') {
      current.hasRemote = true;
      current.remoteStart = Math.min(current.remoteStart, change.sideStart);
      current.remoteEnd = Math.max(current.remoteEnd, change.sideEnd);
    } else {
      current.hasLocal = true;
      current.localStart = Math.min(current.localStart, change.sideStart);
      current.localEnd = Math.max(current.localEnd, change.sideEnd);
    }
  }
  return groups;
}

/**
 * Tag every change from one side with its origin.
 *
 * @param changes Changes computed for the side.
 * @param side Side label.
 * @returns The same changes tagged with the side.
 */
function tagSide(
  changes: Change[],
  side: 'remote' | 'local',
): TaggedChange[] {
  return changes.map((change) => ({ ...change, side }));
}

/** The three token arrays plus their equality predicate. */
interface MergeSides<T> {
  base: T[];
  remote: T[];
  local: T[];
  eq: Equality<T>;
}

/**
 * Build the segment for one grouped change region.
 *
 * @param group Grouped region.
 * @param sides Base, remote and local tokens with the equality predicate.
 * @returns A clean segment when only one side changed or both changed alike,
 *   otherwise a conflict segment.
 */
function groupSegment<T>(
  group: ChangeGroup,
  sides: MergeSides<T>,
): Diff3Segment<T> {
  const { base, remote, local, eq } = sides;
  if (!group.hasRemote) {
    return {
      kind: 'clean',
      tokens: local.slice(group.localStart, group.localEnd),
      origin: 'local',
    };
  }
  if (!group.hasLocal) {
    return {
      kind: 'clean',
      tokens: remote.slice(group.remoteStart, group.remoteEnd),
      origin: 'remote',
    };
  }
  const remoteTokens = remote.slice(group.remoteStart, group.remoteEnd);
  const localTokens = local.slice(group.localStart, group.localEnd);
  if (slicesEqual(remoteTokens, localTokens, eq)) {
    return { kind: 'clean', tokens: remoteTokens, origin: 'both' };
  }
  return {
    kind: 'conflict',
    base: base.slice(group.baseStart, group.baseEnd),
    remote: remoteTokens,
    local: localTokens,
  };
}

/**
 * Merge three token arrays with diff3 semantics.
 *
 * @param base Common ancestor tokens.
 * @param remote Remote-side tokens.
 * @param local Local-side tokens.
 * @param eq Optional token equality predicate (defaults to strict equality).
 * @returns Merge segments in order; joining clean tokens reproduces the merge.
 */
export function diff3<T>(
  base: T[],
  remote: T[],
  local: T[],
  eq?: Equality<T>,
): Diff3Segment<T>[] {
  const equal: Equality<T> = eq ?? ((a, b) => a === b);
  const sides: MergeSides<T> = { base, remote, local, eq: equal };
  const all = [
    ...tagSide(diffSide(base, remote, equal), 'remote'),
    ...tagSide(diffSide(base, local, equal), 'local'),
  ].sort((a, b) => a.baseStart - b.baseStart);

  const segments: Diff3Segment<T>[] = [];
  let bPos = 0;
  for (const group of groupChanges(all)) {
    if (group.baseStart > bPos) {
      segments.push({
        kind: 'clean',
        tokens: base.slice(bPos, group.baseStart),
        origin: 'base',
      });
    }
    segments.push(groupSegment(group, sides));
    bPos = group.baseEnd;
  }
  if (bPos < base.length) {
    segments.push({ kind: 'clean', tokens: base.slice(bPos), origin: 'base' });
  }
  return segments;
}
