/**
 * Browser wiring for the editor's draft section.
 *
 * Every action resolves its git and BFF dependencies on demand so ordinary
 * editor pages never pay for git until a draft action runs.
 */
import type { Decisions, TreeMerge } from '@opendraft/manuscript';
import { ProjectRegistry, workspaceManager } from '@opendraft/workspace';
import type { ProjectRecord, WorkspaceAdapter } from '@opendraft/workspace';
import type { FsClient } from '../../../../packages/git/node_modules/isomorphic-git/index.js';
import type { HttpClient } from '../../../../packages/git/node_modules/isomorphic-git/http/web/index.js';
import type { AbortMergeResult, FinishMergeResult } from '../conflicts/finish';
import { createConflictSessionStore, createMemoryConflictStorage } from '../conflicts/session-store';
import { createWorkspaceConflictStorage } from '../conflicts/workspace-conflict-storage';
import { createRepo } from '../github/bff-client';
import type { BffSession } from '../github/bff-client';
import type { DraftActionContext, DraftSnapshot, UseDraftDeps } from '../hooks/use-draft';
import type { DraftSectionDeps } from '../hooks/use-draft-section';
import { readRevisionStat } from './diff-stat';
import type { DiffStat, RevisionStatOptions } from './diff-stat';
import type { PublishProjectDeps, PublishTarget } from './publish';
import type { CheckSuggestionDeps } from './status';
import type { SendSuggestionInput, SendUpdateInput } from './submit';
type SweepProject = (project: ProjectRecord, session: BffSession) => Promise<void>;
type RequireSession = () => BffSession;
/** Optional injection points for tests and alternate shells. */
export interface DraftSectionDepsOptions extends RevisionStatOptions {
  publishDeps?: PublishProjectDeps;
  sweep?: SweepProject;
  checkDeps?: CheckSuggestionDeps;
  conflictDeps?: ConflictActions;
  onSourceChanged?: UseDraftDeps['onSourceChanged'];
}

/** Browser actions that finish or abort a project's pending session. */
export interface ConflictActions {
  loadConflictCount: (projectId: string) => Promise<number>;
  purgeConflicts: (projectId: string) => Promise<void>;
  finishMerge: (projectId: string) => Promise<FinishMergeResult>;
  abortMerge: (projectId: string) => Promise<AbortMergeResult>;
}
/** Draft snapshot extended with the unresolved conflict hunk count. */
export interface DraftSnapshotWithConflicts extends DraftSnapshot {
  conflictCount: number;
}
/** Draft section dependencies extended with the revision stat reader. */
export interface DraftSectionDepsWithRevision extends DraftSectionDeps {
  revisionStat: (project: ProjectRecord) => Promise<DiffStat | null>;
}
/** Draft section dependencies extended with merge finish and abort actions. */
export interface DraftSectionDepsWithConflicts extends DraftSectionDepsWithRevision {
  load: (project: ProjectRecord) => Promise<DraftSnapshotWithConflicts>;
  finishMerge: (context: DraftActionContext) => Promise<FinishMergeResult>;
  abortMerge: (context: DraftActionContext) => Promise<AbortMergeResult>;
}
interface PublishInputLike {
  owner?: string;
  repo?: string;
  private?: boolean;
}

const SWEPT_PROJECTS = new Set<string>();

/** Count the conflict hunks that still have no recorded decision. */
function undecidedCount(merge: TreeMerge, decisions: Decisions): number {
  let count = 0;
  for (const file of merge.files) {
    for (const segment of file.segments) {
      if (segment.kind === 'conflict' && decisions[segment.hunk.id] === undefined) {
        count += 1;
      }
    }
  }
  return count;
}

/** Open the conflict store of a project's workspace, or a memory store without IndexedDB. */
async function conflictStore(projectId: string) {
  if (typeof indexedDB === 'undefined') return createConflictSessionStore(createMemoryConflictStorage());
  return createConflictSessionStore(createWorkspaceConflictStorage(await workspaceManager.get(projectId)));
}

/**
 * Build the conflict actions of a signed-in viewer.
 *
 * @param session - Signed-in viewer used as the merge commit author.
 * @returns Count, purge, finish and abort actions.
 */
export function createConflictActions(session: BffSession): ConflictActions {
  return {
    loadConflictCount: async (projectId) => {
      const store = await conflictStore(projectId);
      const pending = await store.loadSession();
      if (pending === null) return 0;
      return undecidedCount(pending.merge, await store.decisionsFor(pending.merge));
    },
    purgeConflicts: async (projectId) => {
      await (await conflictStore(projectId)).purgeSession();
    },
    finishMerge: async (projectId) => {
      const { finishProjectMerge } = await import('./browser-deps');
      return finishProjectMerge(session, projectId);
    },
    abortMerge: async (projectId) => {
      const { abortProjectMerge } = await import('./browser-deps');
      return abortProjectMerge(session, projectId);
    },
  };
}

function publishTarget(session: BffSession, input: PublishInputLike): PublishTarget {
  if (input.owner === undefined || input.repo === undefined) {
    throw new Error('Choose an account and a repository name to publish.');
  }
  return {
    owner: input.owner,
    ownerIsUser: input.owner.toLowerCase() === session.login.toLowerCase(),
    name: input.repo,
    private: input.private === true,
  };
}

async function initPublishRepo(
  projectId: string,
  branch: string,
): Promise<{ fs: unknown; dir: string }> {
  await import('../github/buffer-polyfill');
  const git = await import('@opendraft/git');
  const iso = (
    await import('../../../../packages/git/node_modules/isomorphic-git/index.js')
  ).default;
  const fs = git.openProjectFs(projectId);
  const dir = '/';
  try {
    await iso.resolveRef({ fs: fs as FsClient, dir, ref: 'HEAD' });
  } catch {
    await iso.init({ fs: fs as FsClient, dir });
  }
  if (branch !== (await iso.currentBranch({ fs: fs as FsClient, dir }))) {
    await iso.branch({ fs: fs as FsClient, dir, ref: branch, checkout: true });
  }
  return { fs, dir };
}

async function createBrowserPublishDeps(
  session: BffSession,
): Promise<PublishProjectDeps> {
  const git = await import('@opendraft/git');
  const projectRegistry = new ProjectRegistry();
  const http = (
    await import('../../../../packages/git/node_modules/isomorphic-git/http/web/index.js')
  ).default as HttpClient;
  return {
    registry: {
      get: (id) => projectRegistry.get(id),
      setSource: async (id, source) => projectRegistry.setSource(id, source),
    },
    getWorkspace: (id): Promise<WorkspaceAdapter> => workspaceManager.get(id),
    createRepo: (input) => createRepo(input),
    initRepo: (projectId, branch) => initPublishRepo(projectId, branch),
    commitFiles: (fs, dir, opts) => git.commitFilesOnBranch(fs as FsClient, dir, opts),
    push: async (fs, dir, url, branch) => {
      const local = new git.LocalRepo(fs as FsClient, dir, http);
      await local.push({ url, ref: branch });
    },
    relayUrl: (owner, repo) => git.relayUrl(window.location.origin, owner, repo),
    session,
  };
}

async function defaultSweep(project: ProjectRecord, session: BffSession): Promise<void> {
  if (project.source.kind !== 'github') return;
  const { sweepOwnBranches } = await import('./browser-deps');
  await sweepOwnBranches(project.source, session);
}

function fireSweep(
  project: ProjectRecord,
  session: BffSession,
  options: DraftSectionDepsOptions,
): void {
  if (SWEPT_PROJECTS.has(project.id)) return;
  SWEPT_PROJECTS.add(project.id);
  const sweep = options.sweep ?? defaultSweep;
  try {
    void Promise.resolve(sweep(project, session)).catch(() => undefined);
  } catch {
    // A sweep is best-effort and must never fail the snapshot load.
  }
}

async function conflictActionsFor(
  session: BffSession | null,
  options: DraftSectionDepsOptions,
): Promise<ConflictActions | null> {
  if (options.conflictDeps !== undefined) return options.conflictDeps;
  return session === null ? null : createConflictActions(session);
}
async function loadSnapshot(
  project: ProjectRecord,
  session: BffSession | null,
  options: DraftSectionDepsOptions,
): Promise<DraftSnapshotWithConflicts> {
  if (project.source.kind !== 'github') {
    return { status: { state: 'local-only' }, pendingSaves: 0, conflictCount: 0 };
  }
  const { checkSuggestion } = await import('./status');
  const checkDeps = options.checkDeps
    ?? (await import('./browser-deps')).createCheckDeps();
  const status = await checkSuggestion(project.source, await checkDeps);
  if (session !== null) fireSweep(project, session, options);
  const actions = await conflictActionsFor(session, options);
  if (actions === null) return { status, conflictCount: 0 };
  if (status.state === 'merged' || status.state === 'closed') {
    await actions.purgeConflicts(project.id);
    return { status, conflictCount: 0 };
  }
  return { status, conflictCount: await actions.loadConflictCount(project.id) };
}

function draftLifecycle(need: RequireSession) {
  return {
    save: async (context: DraftActionContext) => {
      const [{ saveDraft }, { createSaveDeps }] = await Promise.all([
        import('./save'),
        import('./browser-deps'),
      ]);
      return saveDraft(context.project.id, await createSaveDeps(need()));
    },
    startNew: async (context: DraftActionContext) => {
      const [{ restartSuggestion }, { createRestartDeps }] = await Promise.all([
        import('./restart'),
        import('./browser-deps'),
      ]);
      const deps = await createRestartDeps(need(), context.project.id);
      return restartSuggestion(context.project.id, deps);
    },
  };
}

function submitActions(need: RequireSession) {
  return {
    send: async (context: DraftActionContext, input: SendSuggestionInput) => {
      const [{ sendSuggestion }, { createSubmitDeps }] = await Promise.all([
        import('./submit'),
        import('./browser-deps'),
      ]);
      return sendSuggestion(context.project.id, input, await createSubmitDeps(need()));
    },
    update: async (context: DraftActionContext, input: SendUpdateInput) => {
      const [{ sendUpdate }, { createSubmitDeps }] = await Promise.all([
        import('./submit'),
        import('./browser-deps'),
      ]);
      return sendUpdate(context.project.id, input, await createSubmitDeps(need()));
    },
  };
}

function publishAction(need: RequireSession, options: DraftSectionDepsOptions) {
  return async (context: DraftActionContext, input: PublishInputLike) => {
    const viewer = need();
    const [{ publishProject }, deps] = await Promise.all([
      import('./publish'),
      options.publishDeps ?? createBrowserPublishDeps(viewer),
    ]);
    return publishProject(context.project.id, publishTarget(viewer, input), deps);
  };
}

/**
 * Build the draft section dependencies used by the editor shell.
 *
 * @param session - Signed-in viewer, or null for an anonymous editor.
 * @param options - Optional injected dependencies for tests.
 * @returns Draft section dependencies for {@link useDraftSection}.
 */
export function createDraftSectionDeps(
  session: BffSession | null,
  options: DraftSectionDepsOptions = {},
): DraftSectionDepsWithConflicts {
  const need: RequireSession = () => {
    if (session === null) throw new Error('Sign in to GitHub first.');
    return session;
  };
  const actions = async (): Promise<ConflictActions> =>
    (await conflictActionsFor(session, options)) ?? (() => {
      throw new Error('Sign in to GitHub first.');
    })();
  return {
    load: (project) => loadSnapshot(project, session, options),
    ...draftLifecycle(need),
    ...submitActions(need),
    publish: publishAction(need, options),
    revisionStat: (project) => readRevisionStat(project, options),
    finishMerge: async (context) => (await actions()).finishMerge(context.project.id),
    abortMerge: async (context) => (await actions()).abortMerge(context.project.id),
    onSourceChanged: options.onSourceChanged,
  };
}
