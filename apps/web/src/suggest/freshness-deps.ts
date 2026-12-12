/**
 * Browser wiring for the upstream freshness banner.
 *
 * The check only needs the BFF compare endpoint; the update lazily loads the
 * save pipeline so the main bundle never pays for git code until the user acts
 * on the banner.
 */
import { createElement, useCallback, useMemo } from 'react';
import type { ProjectRecord } from '@opendraft/workspace';
import { FreshnessBanner } from '../components/draft/FreshnessBanner';
import type { BffSession } from '../github/bff-client';
import { fetchCompare } from '../github/bff-compare';
import { useFreshness } from '../hooks/use-freshness';
import { checkFreshness } from './freshness';
import type { Freshness } from './freshness';
import type { UpdateDraftResult } from './update-draft';

/** Injected dependencies of the freshness banner. */
export interface FreshnessDeps {
  /** Check whether the upstream default branch moved past the draft. */
  check: (project: ProjectRecord) => Promise<Freshness>;
  /** Apply upstream commits to the draft. */
  update: (project: ProjectRecord) => Promise<UpdateDraftResult>;
}

/** Props of {@link DraftFreshness}. */
export interface DraftFreshnessProps {
  /** Active project, or null before one is selected. */
  project: ProjectRecord | null;
  /** Signed-in BFF session, or null when signed out. */
  session: BffSession | null;
}

/**
 * Run the upstream comparison of one draft and never throw.
 *
 * @param project - Project to compare.
 * @returns Freshness outcome of the project.
 */
async function checkProject(project: ProjectRecord): Promise<Freshness> {
  if (project.source.kind !== 'github') return { state: 'unknown' };
  return checkFreshness(project.source, { compare: fetchCompare });
}

/**
 * Update one draft from its upstream default branch.
 *
 * @param project - Project to update.
 * @param session - Signed-in BFF session.
 * @returns Banner update outcome.
 */
async function updateProject(
  project: ProjectRecord,
  session: BffSession,
): Promise<UpdateDraftResult> {
  const [{ createSaveDeps }, { saveDraft }, { updateDraft }] = await Promise.all([
    import('./save-deps'),
    import('./save'),
    import('./update-draft'),
  ]);
  const save = await createSaveDeps(session);
  const updateFromDefault = save.updateFromDefault;
  if (updateFromDefault === undefined) throw new Error('Upstream update is not wired');
  return updateDraft(project.id, {
    registry: save.registry,
    saveDraft: (id) => saveDraft(id, save),
    commitWorkspace: save.commitWorkspace,
    updateFromDefault,
  });
}

/**
 * Build the freshness dependencies bound to one session.
 *
 * @param session - Signed-in BFF session.
 * @returns Check and update entry points of the banner.
 */
export function createFreshnessDeps(session: BffSession): FreshnessDeps {
  return {
    check: checkProject,
    update: (project) => updateProject(project, session),
  };
}

/**
 * Render the freshness banner of the active project.
 *
 * Nothing renders and nothing is checked without a session or for a project
 * that is not GitHub-backed.
 *
 * @param props - Active project and session.
 * @returns The banner, or null when it cannot apply.
 */
export function DraftFreshness({ project, session }: DraftFreshnessProps) {
  const source = project?.source.kind === 'github' ? project.source : null;
  const deps = useMemo(
    () => (session === null ? null : createFreshnessDeps(session)),
    [session],
  );
  const enabled = source !== null && deps !== null;
  const revision = source === null ? '' : `${source.syncedSha}:${source.forkBase}`;
  const check = useCallback((): Promise<Freshness> => {
    if (project === null || deps === null) return Promise.resolve({ state: 'unknown' });
    return deps.check(project);
  }, [project, deps]);
  const { freshness } = useFreshness({ enabled, revision, check });
  const onUpdate = useCallback((): Promise<UpdateDraftResult> => {
    if (project === null || deps === null) return Promise.resolve({ kind: 'current' });
    return deps.update(project);
  }, [project, deps]);
  if (source === null || deps === null) return null;
  return createElement(FreshnessBanner, {
    freshness,
    defaultBranch: source.upstream.defaultBranch,
    onUpdate,
  });
}

export default createFreshnessDeps;
