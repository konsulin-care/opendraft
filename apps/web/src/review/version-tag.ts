/**
 * Semver version tags for review rounds.
 *
 * A round ends with an annotated `vX.Y.Z` tag on the merge commit: minor for an
 * approved round, major for a journal submission stage, patch for
 * post-approval fixes. Only strict `vX.Y.Z` tags take part; pre-releases and
 * other tag names are ignored so a stray tag can never skew the next number.
 */

/** Kind of version bump requested for a round. */
export type VersionKind = 'major' | 'minor' | 'patch';

const VERSION_TAG = /^v(\d+)\.(\d+)\.(\d+)$/;

/** A parsed numeric version tag. */
interface ParsedVersion {
  /** Raw tag string. */
  tag: string;
  /** Major component. */
  major: number;
  /** Minor component. */
  minor: number;
  /** Patch component. */
  patch: number;
}

/**
 * Parse tags that match `vX.Y.Z` exactly.
 *
 * @param tags - Candidate tag names.
 * @returns Parsed versions in input order.
 */
function parseTags(tags: readonly string[]): ParsedVersion[] {
  const parsed: ParsedVersion[] = [];
  for (const tag of tags) {
    const match = VERSION_TAG.exec(tag);
    if (!match) continue;
    parsed.push({
      tag,
      major: Number(match[1]),
      minor: Number(match[2]),
      patch: Number(match[3]),
    });
  }
  return parsed;
}

/**
 * Compare two parsed versions numerically.
 *
 * @param a - First version.
 * @param b - Second version.
 * @returns Negative when `a < b`, positive when `a > b`, zero when equal.
 */
function compareVersions(a: ParsedVersion, b: ParsedVersion): number {
  return a.major - b.major || a.minor - b.minor || a.patch - b.patch;
}

/**
 * Find the numerically highest matching tag.
 *
 * @param tags - Candidate tag names.
 * @returns Highest parsed version, or `null` when no tag matches.
 */
function highestVersion(tags: readonly string[]): ParsedVersion | null {
  const parsed = parseTags(tags);
  if (parsed.length === 0) return null;
  return parsed.reduce((highest, current) =>
    compareVersions(current, highest) > 0 ? current : highest,
  );
}

/**
 * Return the highest `vX.Y.Z` tag.
 *
 * @param tags - Candidate tag names.
 * @returns Highest tag string, or `null` when no tag matches.
 */
export function latestVersion(tags: readonly string[]): string | null {
  return highestVersion(tags)?.tag ?? null;
}

/**
 * Compute the next version tag for a round.
 *
 * No matching tag yields `v1.0.0` regardless of kind. Otherwise minor bumps the
 * minor component and resets patch, major bumps major and resets minor and
 * patch, and patch bumps patch.
 *
 * @param tags - Existing tag names.
 * @param kind - Kind of bump to apply.
 * @returns The next `vX.Y.Z` tag.
 */
export function nextVersion(tags: readonly string[], kind: VersionKind): string {
  const highest = highestVersion(tags);
  if (!highest) return 'v1.0.0';
  switch (kind) {
    case 'major':
      return `v${highest.major + 1}.0.0`;
    case 'minor':
      return `v${highest.major}.${highest.minor + 1}.0`;
    case 'patch':
      return `v${highest.major}.${highest.minor}.${highest.patch + 1}`;
  }
}
