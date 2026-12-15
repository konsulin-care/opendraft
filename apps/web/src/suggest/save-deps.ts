/**
 * Save wiring with the upstream default-branch update enabled.
 *
 * The project repository still owns the save machinery; this module only adds
 * the optional update step. The update merges the upstream default branch into
 * the draft before a pushed save runs, using the same merge context as the
 * conflict flow.
 */
import type { FsClient } from '../../../../packages/git/node_modules/isomorphic-git/index.js';
import type { BffSession } from '../github/bff-client';
import {
  createMergeContext,
  createSaveDeps as createRepoDeps,
  mergeShared,
} from './repo-deps';
import type { SaveGitHubDeps } from './save';
import { updateFromDefault } from './update-from-default';
import type { UpdateDeps, UpdateResult } from './update-from-default';

/**
 * Build the update function bound to one session.
 *
 * The deepen callback fetches the upstream default branch with a growing depth,
 * mirroring the integration flow, so a shallow clone can find the merge base.
 *
 * @param session - Signed-in BFF session.
 * @returns Function that updates one project from its upstream default branch.
 */
async function createUpdater(
  session: BffSession,
): Promise<(projectId: string) => Promise<UpdateResult>> {
  const ctx = await createMergeContext(session);
  return async (projectId: string): Promise<UpdateResult> => {
    const shared = await mergeShared(ctx, projectId);
    const deps: UpdateDeps = {
      ...shared,
      deepen: async (round: number): Promise<void> => {
        const project = await ctx.registry.get(projectId);
        if (!project || project.source.kind !== 'github') return;
        const source = project.source;
        const repo = await shared.openRepo(project);
        await ctx.iso.fetch({
          fs: repo.fs as FsClient,
          http: ctx.http,
          dir: repo.dir,
          url: shared.relayUrl(source.upstream.owner, source.upstream.repo),
          ref: source.upstream.defaultBranch,
          singleBranch: true,
          depth: 50 * round,
          relative: true,
        });
      },
    };
    return updateFromDefault(projectId, deps);
  };
}

/**
 * Build the dependencies of {@link saveDraft} with the upstream update enabled.
 *
 * @param session - Signed-in BFF session.
 * @returns Save dependencies that also merge the upstream default branch.
 */
export async function createSaveDeps(session: BffSession): Promise<SaveGitHubDeps> {
  const base = await createRepoDeps(session);
  return { ...base, updateFromDefault: await createUpdater(session) };
}

export default createSaveDeps;
