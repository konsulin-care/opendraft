/**
 * Round tag derivation and tag message composition.
 *
 * A revision round is tagged with a `vX.Y.Z` tag derived from the existing
 * version tags and the branch-scoped round index. The flow never performs an
 * ancestry walk: the caller knows which round it is on the branch, so round 1
 * opens a new version line (minor bump) and later rounds stack patches on it.
 * Major stays reserved for a publisher milestone and is never produced here.
 */

/** Context needed to derive the round tag. */
export interface RoundTagInput {
  /** Existing tag names; only strict `vX.Y.Z` tags take part. */
  tags: readonly string[];
  /** One-based round index scoped to the current branch. */
  roundIndex: number;
}

/** Context needed to build the annotated tag message. */
export interface RoundTagMessageInput {
  /** One-based round index scoped to the current branch. */
  roundIndex: number;
  /** Manuscript id the revision belongs to. */
  manuscriptId: string;
  /** Full commit sha of the pushed revision. */
  sha: string;
}

const VERSION_TAG = /^v(\d+)\.(\d+)\.(\d+)$/;

/** Length of the abbreviated sha used in the tag message. */
const SHORT_SHA_LENGTH = 7;

/** A parsed numeric version tag. */
interface ParsedVersion {
  /** Major component. */
  major: number;
  /** Minor component. */
  minor: number;
  /** Patch component. */
  patch: number;
}

/**
 * Find the numerically highest `vX.Y.Z` tag.
 *
 * Pre-releases and other tag names are ignored so a stray tag can never skew
 * the derived version.
 *
 * @param tags - Candidate tag names.
 * @returns Highest parsed version, or `null` when no tag matches.
 */
function highestVersion(tags: readonly string[]): ParsedVersion | null {
  let highest: ParsedVersion | null = null;
  for (const tag of tags) {
    const match = VERSION_TAG.exec(tag);
    if (!match) continue;
    const current: ParsedVersion = {
      major: Number(match[1]),
      minor: Number(match[2]),
      patch: Number(match[3]),
    };
    if (
      !highest ||
      current.major > highest.major ||
      (current.major === highest.major && current.minor > highest.minor) ||
      (current.major === highest.major &&
        current.minor === highest.minor &&
        current.patch > highest.patch)
    ) {
      highest = current;
    }
  }
  return highest;
}

/**
 * Derive the version tag of a revision round.
 *
 * No matching tag yields `v0.1.0`. The first round on a branch bumps the minor
 * version of the highest tag and resets patch; later rounds on the same branch
 * bump patch. The major component is never incremented.
 *
 * @param input - Existing tags and the branch-scoped round index.
 * @returns The derived `vX.Y.Z` tag.
 */
export function roundTag(input: RoundTagInput): string {
  const highest = highestVersion(input.tags);
  if (!highest) return 'v0.1.0';
  if (input.roundIndex <= 1) {
    return `v${highest.major}.${highest.minor + 1}.0`;
  }
  return `v${highest.major}.${highest.minor}.${highest.patch + 1}`;
}

/**
 * Build the annotated tag message of a revision round.
 *
 * @param input - Round index, manuscript id and pushed commit sha.
 * @returns The message in `Round N revision · <id> · <short sha>` form.
 */
export function roundTagMessage(input: RoundTagMessageInput): string {
  const shortSha = input.sha.slice(0, SHORT_SHA_LENGTH);
  return `Round ${input.roundIndex} revision · ${input.manuscriptId} · ${shortSha}`;
}
