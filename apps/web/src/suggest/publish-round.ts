/**
 * Publish a revision round for handoff.
 *
 * A round saves the draft through the regular commit and push pipeline, tags
 * the pushed commit with the derived `vX.Y.Z` round version through the BFF
 * annotated-tag endpoint, then lists the version tag refs for the review-link
 * dialog with the new tag first. Tagging and tag listing are best effort: any
 * failure degrades to the untagged commit sha so the handoff never blocks.
 */

import type { ProjectSourceGitHub } from '@opendraft/workspace';
import type { CreateTagResult, TagInput } from '../github/bff-review';
import type { TagRef } from '../reader/github-tags';
import { roundTag, roundTagMessage } from './round-tag';
import { saveDraft } from './save';
import type { SaveGitHubDeps } from './save';

/** Input of {@link publishRound}. */
export interface PublishRoundInput {
  /** Project id of the draft being published. */
  projectId: string;
  /** Manuscript id written into the annotated tag message. */
  manuscriptId?: string;
  /** One-based round index on the current branch; defaults to the first round. */
  roundIndex?: number;
}

/** Injected dependencies of {@link publishRound}. */
export interface PublishRoundDeps extends SaveGitHubDeps {
  /** Create an annotated tag on the push target; an existing tag is benign. */
  createTag: (
    owner: string,
    repo: string,
    input: TagInput,
  ) => Promise<CreateTagResult>;
  /** List version tag refs of the push target, newest first. */
  listTagRefs: (owner: string, repo: string) => Promise<TagRef[]>;
}

/** A published round ready for the review-link dialog. */
export interface PublishedRound {
  /** Discriminator of a completed round. */
  kind: 'round';
  /** Pushed commit sha; tagged when tagging succeeded. */
  sha: string;
  /** Derived round tag, or null when tagging or tag listing failed. */
  tag: string | null;
  /** Version tag refs for the dialog, the new tag first when one was created. */
  tags: TagRef[];
  /** True when the save found nothing new, so no round tag was created. */
  unchanged: boolean;
}

/** Result of {@link publishRound}. */
export type PublishRoundResult =
  | PublishedRound
  | { kind: 'pending'; pendingSaves: number };

/** One round tag with the tag refs to show in the dialog. */
interface TaggedRound {
  /** Created tag name, or null when tagging failed. */
  tag: string | null;
  /** Tag refs with the new tag first. */
  tags: TagRef[];
}

/** Shared context of one round: resolved source, input and dependencies. */
interface RoundContext {
  /** Stored GitHub source of the draft being published. */
  source: ProjectSourceGitHub;
  /** Project id, manuscript id and branch-scoped round index. */
  input: PublishRoundInput;
  /** Injected save, repository and tag dependencies. */
  deps: PublishRoundDeps;
}

/** Load the GitHub source of a draft project. */
async function loadSource(
  projectId: string,
  deps: PublishRoundDeps,
): Promise<ProjectSourceGitHub> {
  const project = await deps.registry.get(projectId);
  if (!project) throw new Error(`Project not found: ${projectId}`);
  if (project.source.kind !== 'github') {
    throw new Error(`Project is not a GitHub suggestion: ${projectId}`);
  }
  return project.source;
}

/** List version tag refs, treating a failure as an empty listing. */
async function listRefs(
  source: ProjectSourceGitHub,
  deps: PublishRoundDeps,
): Promise<TagRef[] | null> {
  try {
    return await deps.listTagRefs(source.owner, source.repo);
  } catch {
    return null;
  }
}

/** Create the round tag and put it first in the dialog refs. */
async function tagPushedCommit(
  context: RoundContext,
  sha: string,
  refs: readonly TagRef[],
): Promise<TaggedRound> {
  const { source, input, deps } = context;
  const roundIndex = input.roundIndex ?? 1;
  const tag = roundTag({ tags: refs.map((ref) => ref.name), roundIndex });
  const message = roundTagMessage({
    roundIndex,
    manuscriptId: input.manuscriptId ?? input.projectId,
    sha,
  });
  try {
    await deps.createTag(source.owner, source.repo, { tag, sha, message });
  } catch {
    return { tag: null, tags: [...refs] };
  }
  const tags = [{ name: tag, sha }, ...refs.filter((ref) => ref.name !== tag)];
  return { tag, tags };
}

/**
 * Build the pushed-round outcome, tagging the commit when a round is due.
 *
 * @param context - Resolved source, input and dependencies of the round.
 * @param sha - Pushed commit sha.
 * @param refs - Version tag refs listed before the save, or null on failure.
 * @returns The pushed sha with the derived tag and dialog refs.
 */
async function pushedRound(
  context: RoundContext,
  sha: string,
  refs: readonly TagRef[] | null,
): Promise<PublishedRound> {
  if (refs === null) return { kind: 'round', sha, tag: null, tags: [], unchanged: false };
  const { tag, tags } = await tagPushedCommit(context, sha, refs);
  return { kind: 'round', sha, tag, tags, unchanged: false };
}

/**
 * Publish a revision round: save, tag the pushed commit, list the tag refs.
 *
 * The round saves through the existing save pipeline, so an offline push is
 * reported as pending and creates no tag. Tag listing happens before the save
 * because the derived version needs the existing tags; the new tag is then
 * prepended so the dialog preselects it. A failed tag listing yields no tag and
 * no refs, and a failed tag creation yields the untagged commit sha.
 *
 * @param input - Project id, manuscript id and branch-scoped round index.
 * @param deps - Injected save, repository and tag dependencies.
 * @returns The published round, or a pending save count when offline.
 * @throws Error when the project is missing or is not backed by GitHub.
 */
export async function publishRound(
  input: PublishRoundInput,
  deps: PublishRoundDeps,
): Promise<PublishRoundResult> {
  const source = await loadSource(input.projectId, deps);
  const context: RoundContext = { source, input, deps };
  const refs = await listRefs(source, deps);
  const saved = await saveDraft(input.projectId, deps);
  if (saved.kind === 'pending') {
    return { kind: 'pending', pendingSaves: saved.pendingSaves };
  }
  if (saved.kind === 'unchanged') {
    return {
      kind: 'round',
      sha: saved.sha ?? '',
      tag: null,
      tags: refs ?? [],
      unchanged: true,
    };
  }
  return pushedRound(context, saved.sha, refs);
}

export default publishRound;
