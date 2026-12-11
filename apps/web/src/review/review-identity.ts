/**
 * Resolve who is reviewing and against which base.
 *
 * A local project has no remote, so anonymous and signed-in authors alike may
 * push and start from the zero sha. A GitHub project uses the signed-in login,
 * the upstream push permission and the commit the files were synced with.
 */

import type { ProjectSource, ProjectSourceGitHub } from '@opendraft/workspace';

/** Reserved handle of anonymous, local-only authors; invalid on GitHub. */
export const LOCAL_HANDLE = '_local';

/** All-zero sha used as the base of a local project. */
export const ZERO_SHA = '0'.repeat(40);

/** A signed-in session, or null for an anonymous viewer. */
export interface ReviewSession {
  /** GitHub login of the signed-in user. */
  login: string;
}

/** Upstream permissions relevant to review saves. */
export interface ReviewPermissions {
  /** Whether the viewer may push to the upstream repository. */
  push: boolean;
}

/** Input of {@link resolveReviewIdentity}. */
export interface ReviewIdentityInput {
  /** Project source: local, or GitHub with its sync state. */
  source: ProjectSource;
  /** Signed-in session, or null when anonymous. */
  session: ReviewSession | null;
  /** Upstream permissions, or null when unknown. */
  permissions: ReviewPermissions | null;
}

/** Identity and base a review draft is authored under. */
export interface ReviewIdentity {
  /** Author handle for new threads, ids and session file names. */
  login: string;
  /** Whether saves may push to the upstream repository. */
  canPush: boolean;
  /** Commit sha the review base is taken from. */
  base: string;
}

/**
 * Resolve the reviewer identity and review base of a project.
 *
 * @param input - Project source, session and upstream permissions.
 * @returns The author login, push capability and base sha.
 */
export function resolveReviewIdentity(input: ReviewIdentityInput): ReviewIdentity {
  const login = input.session?.login ?? LOCAL_HANDLE;
  if (input.source.kind === 'local') {
    return { login, canPush: true, base: ZERO_SHA };
  }
  const github: ProjectSourceGitHub = input.source;
  const canPush = input.session !== null && input.permissions?.push === true;
  return { login, canPush, base: github.syncedSha };
}
