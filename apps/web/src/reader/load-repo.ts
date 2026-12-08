/** Repository loader for the reader, preferring cache, then GitHub, then the relay. */

import type { WorkspaceAdapter } from '@opendraft/workspace';
import { MemoryWorkspace, readOnlyWorkspace } from '@opendraft/workspace';
import { parse } from 'yaml';
import { defaultBlobCache } from './blob-cache';
import {
  loadPublicSnapshot as loadGithubPublicSnapshot,
  NotFoundError,
  rawFileUrl,
} from './github-public';
import type { PublicSnapshot, ResolvedCommit } from './github-public';
import { lazyWorkspace } from './lazy-workspace';
import type { LazyWorkspaceEntry } from './lazy-workspace';
import type { CachedSnapshot, SaveSnapshotOptions } from './reader-cache';
import type { ReaderRoute } from './route';

/** A stage reported while a repository is being loaded. */
export type LoadPhase = 'checking' | 'opening' | 'downloading' | 'saving' | 'preparing';

/** Callback invoked with each loading phase. */
export type OnLoadPhase = (phase: LoadPhase) => void;

/** Path of the project configuration file inside a repository. */
const CONFIG_PATH = 'opendraft.yml';

/** One manuscript listed in `opendraft.yml`. */
export interface ManuscriptEntry {
  id: string;
  path: string;
}

/** A loaded repository pinned to one commit. */
export interface LoadedRepo {
  sha: string;
  workspace: WorkspaceAdapter;
  isOpenDraft: boolean;
  manuscripts: ManuscriptEntry[];
  /** Resolve the current commit and return it when it differs from this snapshot. */
  checkForUpdate?: () => Promise<string | null>;
}

/** A snapshot returned by the anonymous or relayed load path. */
export interface RepoSnapshot {
  sha: string;
  files: Map<string, string>;
  /** Optional tree manifest for lazy public workspaces. */
  tree?: LazyWorkspaceEntry[];
  /** Optional lazy blob downloader supplied by the public loader. */
  fetchBlob?: (path: string, sha: string) => Promise<string>;
}

/** Injected dependencies of {@link loadRepo}. */
export interface LoadRepoDeps {
  resolveCommit: (owner: string, repo: string, ref?: string) => Promise<ResolvedCommit>;
  loadPublicSnapshot: (
    owner: string,
    repo: string,
    ref: string | undefined,
    commit: ResolvedCommit,
  ) => Promise<PublicSnapshot>;
  cache: {
    loadSnapshot: (owner: string, repo: string, sha: string) => Promise<CachedSnapshot | null>;
    // Mirrors reader-cache.saveSnapshot: positional owner/repo/sha/files plus flags.
    /* eslint-disable max-params */
    saveSnapshot: (
      owner: string,
      repo: string,
      sha: string,
      files: Map<string, string>,
      options?: SaveSnapshotOptions,
    ) => Promise<void>;
    /* eslint-enable max-params */
    loadLatest?: (owner: string, repo: string, ref: string | undefined) => Promise<string | null>;
    saveLatest?: (owner: string, repo: string, ref: string | undefined, sha: string) => Promise<void>;
  };
  getSession: () => Promise<unknown>;
  cloneViaRelay: (owner: string, repo: string, ref?: string) => Promise<RepoSnapshot>;
}

/** Loader shape emitted by the default GitHub dependency before T14. */
type LegacyLoadPublicSnapshot = (owner: string, repo: string, ref?: string) => Promise<PublicSnapshot>;

/** Dependencies accepted for compatibility with the pre-T14 default wiring. */
type LegacyLoadRepoDeps = Omit<LoadRepoDeps, 'loadPublicSnapshot'> & {
  loadPublicSnapshot: LegacyLoadPublicSnapshot;
};

/** Parse well-formed `{ id, path }` entries out of `opendraft.yml`; empty when unparseable. */
export function parseManuscripts(raw: string): ManuscriptEntry[] {
  let config: unknown;
  try {
    config = parse(raw);
  } catch {
    return [];
  }
  if (typeof config !== 'object' || config === null) return [];

  const listed = (config as { manuscripts?: unknown }).manuscripts;
  if (!Array.isArray(listed)) return [];

  const entries: ManuscriptEntry[] = [];
  for (const item of listed) {
    if (typeof item !== 'object' || item === null) continue;
    const { id, path } = item as { id?: unknown; path?: unknown };
    if (typeof id === 'string' && typeof path === 'string') {
      entries.push({ id, path });
    }
  }
  return entries;
}

/** Download one cached-snapshot blob, reusing the shared content-addressed cache. */
async function fetchCachedBlob(
  route: ReaderRoute,
  sha: string,
  path: string,
  blobSha: string,
): Promise<string> {
  const cached = await defaultBlobCache.get(blobSha);
  if (cached !== null) return cached;

  const response = await fetch(rawFileUrl(route.owner, route.repo, sha, path));
  if (!response.ok) throw new Error(`GitHub request failed with status ${response.status}`);
  const text = await response.text();
  await defaultBlobCache.set(blobSha, text);
  return text;
}

/** Build the read-only workspace plus derived project metadata for a snapshot. */
async function toLoadedRepo(snapshot: RepoSnapshot, route?: ReaderRoute): Promise<LoadedRepo> {
  const cachedTree = (snapshot.files as CachedSnapshot).tree;
  const tree = snapshot.tree ?? cachedTree;
  const fetchBlob =
    snapshot.fetchBlob ??
    (route ? (path: string, sha: string) => fetchCachedBlob(route, snapshot.sha, path, sha) : undefined);
  let workspace: WorkspaceAdapter;

  if (tree !== undefined && fetchBlob !== undefined) {
    workspace = lazyWorkspace({ entries: tree, eager: snapshot.files, fetchBlob });
  } else {
    const inner = new MemoryWorkspace();
    for (const [path, content] of snapshot.files) {
      await inner.writeFile(path, content);
    }
    workspace = readOnlyWorkspace(inner);
  }

  const config = snapshot.files.get(CONFIG_PATH);

  return {
    sha: snapshot.sha,
    workspace,
    isOpenDraft: config !== undefined,
    manuscripts: config === undefined ? [] : parseManuscripts(config),
  };
}

/** Load a public snapshot at an already resolved commit without a second lookup. */
export function loadPublicSnapshotAtCommit(
  owner: string,
  repo: string,
  ref: string | undefined,
  commit: ResolvedCommit,
): Promise<PublicSnapshot> {
  return loadGithubPublicSnapshot(owner, repo, ref, fetch, { commit, blobs: defaultBlobCache });
}

/** Store the latest-SHA pointer when the cache dependency supports it. */
async function saveLatestPointer(
  deps: LoadRepoDeps | LegacyLoadRepoDeps,
  route: ReaderRoute,
  sha: string,
): Promise<void> {
  if (deps.cache.saveLatest) await deps.cache.saveLatest(route.owner, route.repo, route.ref, sha);
}

/** Open the cached latest snapshot with a background update check, if possible. */
async function openLatestSnapshot(
  route: ReaderRoute,
  deps: LoadRepoDeps | LegacyLoadRepoDeps,
  onPhase: OnLoadPhase,
): Promise<LoadedRepo | null> {
  if (!deps.cache.loadLatest) return null;

  const { owner, repo, ref } = route;
  const latest = await deps.cache.loadLatest(owner, repo, ref);
  if (latest === null) return null;

  const files = await deps.cache.loadSnapshot(owner, repo, latest);
  if (files === null) return null;

  onPhase('opening');
  const loaded = await toLoadedRepo({ sha: latest, files }, route);
  return {
    ...loaded,
    checkForUpdate: async () => {
      const commit = await deps.resolveCommit(owner, repo, ref);
      return commit.sha === latest ? null : commit.sha;
    },
  };
}

/** Resolve the ref and load the snapshot from cache, GitHub or the relay. */
async function loadFromNetwork(
  route: ReaderRoute,
  deps: LoadRepoDeps | LegacyLoadRepoDeps,
  onPhase: OnLoadPhase,
  loadSnapshotForCommit: LoadRepoDeps['loadPublicSnapshot'],
): Promise<LoadedRepo> {
  const { owner, repo, ref } = route;
  let downloadStarted = false;

  try {
    const commit = await deps.resolveCommit(owner, repo, ref);
    onPhase('checking');

    const cached = await deps.cache.loadSnapshot(owner, repo, commit.sha);
    if (cached !== null) {
      onPhase('opening');
      await saveLatestPointer(deps, route, commit.sha);
      return await toLoadedRepo({ sha: commit.sha, files: cached }, route);
    }

    downloadStarted = true;
    onPhase('downloading');
    const snapshot = await loadSnapshotForCommit(owner, repo, ref, commit);
    onPhase('saving');
    if (snapshot.tree !== undefined) {
      await deps.cache.saveSnapshot(owner, repo, snapshot.sha, snapshot.files, {
        tree: snapshot.tree,
      });
    } else {
      await deps.cache.saveSnapshot(owner, repo, snapshot.sha, snapshot.files);
    }
    await saveLatestPointer(deps, route, snapshot.sha);
    onPhase('preparing');
    return await toLoadedRepo(snapshot, route);
  } catch (error) {
    if (!(error instanceof NotFoundError)) throw error;

    const session = await deps.getSession();
    if (!session) throw error;

    if (!downloadStarted) onPhase('downloading');
    const snapshot = await deps.cloneViaRelay(owner, repo, ref);
    onPhase('saving');
    await deps.cache.saveSnapshot(owner, repo, snapshot.sha, snapshot.files, { private: true });
    await saveLatestPointer(deps, route, snapshot.sha);
    onPhase('preparing');
    return await toLoadedRepo(snapshot);
  }
}

/** Load a route into a read-only workspace, preferring cache over network. */
export async function loadRepo(
  route: ReaderRoute,
  deps: LoadRepoDeps | LegacyLoadRepoDeps,
  onPhase: OnLoadPhase = () => {},
  options: { fresh?: boolean } = {},
): Promise<LoadedRepo> {
  const loadSnapshotForCommit: LoadRepoDeps['loadPublicSnapshot'] =
    deps.loadPublicSnapshot === loadGithubPublicSnapshot
      ? loadPublicSnapshotAtCommit
      : (deps.loadPublicSnapshot as LoadRepoDeps['loadPublicSnapshot']);

  if (!options.fresh) {
    const opened = await openLatestSnapshot(route, deps, onPhase);
    if (opened !== null) return opened;
  }

  return loadFromNetwork(route, deps, onPhase, loadSnapshotForCommit);
}

/** Clone through the authenticated git relay, loading git only when needed. */
export async function cloneViaRelay(owner: string, repo: string, ref?: string): Promise<RepoSnapshot> {
  await import('../github/buffer-polyfill');
  const { RemoteGit, relayUrl, readWorkingFiles } = await import('@opendraft/git');
  const http = (await import('../../../../packages/git/node_modules/isomorphic-git/http/web/index.js')).default;

  const remote = new RemoteGit({ http });
  const { sha } = await remote.clone(relayUrl(window.location.origin, owner, repo), ref);
  const files = await readWorkingFiles(remote.fs, remote.dir);

  return { sha, files };
}

export default cloneViaRelay;
