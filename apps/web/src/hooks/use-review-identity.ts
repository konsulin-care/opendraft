/**
 * Resolve the review identity of the active project.
 *
 * Local projects need no remote lookup: they push and start from the zero
 * sha. A GitHub project asks the BFF for the upstream permissions of the
 * signed-in viewer so push access decides whether saves target main or a
 * fork, and starts from the commit the files were synced with.
 */

import { useEffect, useState } from 'react';

import type { ProjectSource } from '@opendraft/workspace';

import type { BffSession, RepoPermissions } from '../github/bff-client';
import { getRepoPermissions } from '../github/bff-client';
import type { ReviewIdentity, ReviewPermissions } from '../review/review-identity';
import { resolveReviewIdentity } from '../review/review-identity';

/** Input of {@link useReviewIdentity}. */
export interface UseReviewIdentityInput {
  /** Active project source, or undefined when unknown. */
  source: ProjectSource | undefined;
  /** Signed-in session, or null for an anonymous viewer. */
  session: BffSession | null;
  /** Read permissions for an upstream repository; defaults to the BFF client. */
  getPermissions?: (owner: string, repo: string) => Promise<RepoPermissions>;
}

/** Upstream repository coordinates of a GitHub project source. */
interface UpstreamTarget {
  owner: string;
  repo: string;
}

/**
 * Extract the upstream owner and repository of a source that has one.
 *
 * @param source - Active project source, or undefined.
 * @returns The upstream coordinates, or null for local or missing sources.
 */
function upstreamOf(source: ProjectSource | undefined): UpstreamTarget | null {
  if (source?.kind !== 'github') return null;
  return { owner: source.upstream.owner, repo: source.upstream.repo };
}

/**
 * Load the signed-in viewer's upstream permissions once per repository.
 *
 * Signed-out viewers and local projects resolve to null without touching the
 * BFF. Results from a superseded lookup are discarded.
 *
 * @param target - Upstream repository coordinates, or null.
 * @param signedIn - Whether a session exists.
 * @param getPermissions - Permission lookup.
 * @returns The push permission, or null while unknown.
 */
function useUpstreamPermissions(
  target: UpstreamTarget | null,
  signedIn: boolean,
  getPermissions: (owner: string, repo: string) => Promise<RepoPermissions>,
): ReviewPermissions | null {
  const [permissions, setPermissions] = useState<ReviewPermissions | null>(null);
  const owner = target?.owner;
  const repo = target?.repo;

  useEffect(() => {
    if (!signedIn || owner === undefined || repo === undefined) {
      setPermissions(null);
      return undefined;
    }
    let cancelled = false;
    getPermissions(owner, repo).then(
      (result) => {
        if (!cancelled) setPermissions({ push: result.push });
      },
      () => {
        if (!cancelled) setPermissions(null);
      },
    );
    return () => {
      cancelled = true;
    };
  }, [signedIn, owner, repo, getPermissions]);

  return permissions;
}

/**
 * Resolve who reviews the active project and against which base.
 *
 * The returned identity is recomputed when the session, the source or the
 * loaded permissions change. Permissions start unknown, so a GitHub project
 * reads as non-pushing until the lookup resolves; a local project is always
 * pushing.
 *
 * @param input - Project source, session and injectable permission lookup.
 * @returns The reviewer login, push capability and review base sha.
 */
export function useReviewIdentity({
  source,
  session,
  getPermissions = getRepoPermissions,
}: UseReviewIdentityInput): ReviewIdentity {
  const target = upstreamOf(source);
  const permissions = useUpstreamPermissions(target, session !== null, getPermissions);
  return resolveReviewIdentity({
    source: source ?? { kind: 'local' },
    session,
    permissions,
  });
}
