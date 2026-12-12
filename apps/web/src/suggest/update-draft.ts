/**
 * Banner update action for a GitHub-backed draft.
 *
 * A pushed draft applies the update through the save pipeline: the draft
 * remote is integrated, the upstream default branch is merged, and a clean
 * merge is pushed right away. An unpushed draft only commits the workspace
 * and merges upstream locally, so the Update button never pushes.
 */

import type { ProjectRecord } from '@opendraft/workspace';
import type { SaveGitHubResult } from './save';
import type { UpdateResult } from './update-from-default';

/** Outcome of the banner Update button. */
export type UpdateDraftResult =
  | { kind: 'updated' }
  | { kind: 'current' }
  | { kind: 'conflicted'; count: number }
  | { kind: 'pending' };

/** Registry operations needed by {@link updateDraft}. */
export interface UpdateDraftRegistry {
  get: (id: string) => Promise<ProjectRecord | undefined>;
}

/** Injected dependencies of {@link updateDraft}. */
export interface UpdateDraftDeps {
  registry: UpdateDraftRegistry;
  /** Full save pipeline, including draft-remote integration and push. */
  saveDraft: (id: string) => Promise<SaveGitHubResult>;
  commitWorkspace: (id: string, message: string) => Promise<string | null>;
  updateFromDefault: (id: string) => Promise<UpdateResult>;
}

/** Map a save-pipeline result onto the banner contract. */
function fromSave(result: SaveGitHubResult): UpdateDraftResult {
  switch (result.kind) {
    case 'saved':
    case 'merged':
      return { kind: 'updated' };
    case 'unchanged':
      return { kind: 'current' };
    case 'conflicted':
      return { kind: 'conflicted', count: result.count };
    case 'pending':
      return { kind: 'pending' };
  }
}

/** Map an upstream update result onto the banner contract. */
function fromUpdate(result: UpdateResult): UpdateDraftResult {
  switch (result.kind) {
    case 'updated':
      return { kind: 'updated' };
    case 'current':
      return { kind: 'current' };
    case 'conflicted':
      return { kind: 'conflicted', count: result.count };
  }
}

/**
 * Update a draft from its upstream default branch.
 *
 * Pushed drafts delegate to the save pipeline, which commits, integrates the
 * draft remote, merges upstream and pushes a clean result. Unpushed drafts
 * commit the workspace, then merge upstream locally without pushing.
 *
 * @param projectId - Project id of the draft.
 * @param deps - Registry plus save and update entry points.
 * @returns Updated, current, conflicted with a count, or pending.
 */
export async function updateDraft(
  projectId: string,
  deps: UpdateDraftDeps,
): Promise<UpdateDraftResult> {
  const project = await deps.registry.get(projectId);
  if (!project) throw new Error(`Project not found: ${projectId}`);
  if (project.source.kind !== 'github') {
    throw new Error(`Project is not a GitHub project: ${projectId}`);
  }
  const { source } = project;

  if (source.pushed) {
    return fromSave(await deps.saveDraft(projectId));
  }

  const defaultBranch = source.upstream.defaultBranch;
  await deps.commitWorkspace(
    projectId,
    `WIP: save edits before updating from ${defaultBranch}`,
  );
  return fromUpdate(await deps.updateFromDefault(projectId));
}

export default updateDraft;
