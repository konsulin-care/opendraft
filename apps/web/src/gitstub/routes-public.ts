/**
 * Gitstub public GitHub REST and raw-content routes.
 *
 * These answer the `https://api.github.com/repos/{owner}/{repo}/...` and
 * `https://raw.githubusercontent.com/{owner}/{repo}/{ref}/{path}` requests made
 * by the anonymous reader clients in `apps/web/src/reader/github-*.ts`. The
 * JSON mirrors GitHub's public API shapes (not the BFF wrappers) so the real
 * reader functions behave identically against the demo.
 */

import git from '../../../../packages/git/node_modules/isomorphic-git/index.js';
import type { FsClient } from '../../../../packages/git/node_modules/isomorphic-git/index.js';
import type { GitstubStore } from '@opendraft/git';
import type { GitstubRequestContext, GitstubRoute } from './router';
import { errorResponse, jsonResponse } from './router';
import type { GitstubStateStore } from './state';

const REPOS_PATH = '/repos';
const RAW_HOST = 'raw.githubusercontent.com';
const OWNER_PATTERN = /^[A-Za-z0-9-]{1,39}$/;
const REPO_PATTERN = /^[A-Za-z0-9._-]{1,100}$/;
const SHA_PATTERN = /^[0-9a-f]{40}$/;

interface TreeEntryBody { path: string; mode: string; type: string; sha: string; size: number }

interface Comparison {
  mergeBaseSha: string;
  headSha: string;
  commits: Array<{ sha: string }>;
  files: Array<{ filename: string; status: string }>;
}

function storeFs(store: GitstubStore): FsClient {
  return (store as unknown as { fs: FsClient }).fs;
}

async function resolveOid(fs: FsClient, gitdir: string, ref: string): Promise<string> {
  if (SHA_PATTERN.test(ref)) return ref;
  for (const candidate of [`refs/heads/${ref}`, `refs/tags/${ref}`, ref]) {
    try {
      return await git.resolveRef({ fs, gitdir, ref: candidate });
    } catch {
      // Try the next ref shape.
    }
  }
  throw new Error(`Unknown ref ${ref}`);
}

function repoParams(context: GitstubRequestContext): { owner: string; repo: string } | Response {
  const { owner, repo } = context.params;
  if (!owner || !OWNER_PATTERN.test(owner)) return errorResponse(400, 'invalid_request');
  if (!repo || repo === '.' || repo === '..' || !REPO_PATTERN.test(repo)) {
    return errorResponse(400, 'invalid_request');
  }
  return { owner, repo };
}

interface TreeWalk { fs: FsClient; gitdir: string; prefix: string; out: TreeEntryBody[] }

async function walkTree(walk: TreeWalk, oid: string): Promise<void> {
  const { fs, gitdir, prefix, out } = walk;
  const { tree } = await git.readTree({ fs, gitdir, oid });
  for (const entry of tree) {
    const path = prefix ? `${prefix}/${entry.path}` : entry.path;
    if (entry.type === 'tree') {
      out.push({ path, mode: entry.mode, type: 'tree', sha: entry.oid, size: 0 });
      await walkTree({ ...walk, prefix: path }, entry.oid);
      continue;
    }
    const { blob } = await git.readBlob({ fs, gitdir, oid: entry.oid });
    out.push({ path, mode: entry.mode, type: 'blob', sha: entry.oid, size: blob.byteLength });
  }
}

async function commitTree(fs: FsClient, gitdir: string, commitOid: string): Promise<TreeEntryBody[]> {
  const { commit } = await git.readCommit({ fs, gitdir, oid: commitOid });
  const out: TreeEntryBody[] = [];
  await walkTree({ fs, gitdir, prefix: '', out }, commit.tree);
  return out;
}

async function newCommits(fs: FsClient, gitdir: string, baseSha: string, headSha: string): Promise<Array<{ sha: string }>> {
  const [baseHistory, headHistory] = await Promise.all([
    git.log({ fs, gitdir, ref: baseSha, force: true }),
    git.log({ fs, gitdir, ref: headSha, force: true }),
  ]);
  const baseSet = new Set(baseHistory.map((entry) => entry.oid));
  return headHistory
    .filter((entry) => !baseSet.has(entry.oid))
    .reverse()
    .map((entry) => ({ sha: entry.oid }));
}

function changedFiles(
  baseFiles: Map<string, string>,
  headFiles: Map<string, string>,
): Array<{ filename: string; status: string }> {
  const files: Array<{ filename: string; status: string }> = [];
  for (const path of [...new Set([...baseFiles.keys(), ...headFiles.keys()])].sort()) {
    if (baseFiles.get(path) === headFiles.get(path)) continue;
    const status = !baseFiles.has(path) ? 'added' : !headFiles.has(path) ? 'removed' : 'modified';
    files.push({ filename: path, status });
  }
  return files;
}

async function commitFiles(fs: FsClient, gitdir: string, commitOid: string): Promise<Map<string, string>> {
  const entries = await commitTree(fs, gitdir, commitOid);
  return new Map(
    entries.filter((entry) => entry.type === 'blob').map((entry) => [entry.path, entry.sha]),
  );
}

function splitHead(head: string, fallbackOwner: string): { owner: string; branch: string } {
  const index = head.indexOf(':');
  if (index === -1) return { owner: fallbackOwner, branch: head };
  return { owner: head.slice(0, index), branch: head.slice(index + 1) };
}

async function handleCommit(context: GitstubRequestContext, repos: GitstubStore): Promise<Response> {
  const params = repoParams(context);
  if (params instanceof Response) return params;
  try {
    const fs = storeFs(repos);
    const gitdir = repos.gitdirFor(params.owner, params.repo);
    const oid = await resolveOid(fs, gitdir, context.params.ref ?? 'HEAD');
    const { commit } = await git.readCommit({ fs, gitdir, oid });
    return jsonResponse({
      sha: oid,
      commit: {
        message: commit.message,
        tree: { sha: commit.tree },
        author: commit.author,
        committer: commit.committer,
      },
    });
  } catch {
    return errorResponse(404, 'not_found');
  }
}

async function handleTree(context: GitstubRequestContext, repos: GitstubStore): Promise<Response> {
  const params = repoParams(context);
  if (params instanceof Response) return params;
  try {
    const fs = storeFs(repos);
    const oid = context.params.sha ?? '';
    const out: TreeEntryBody[] = [];
    await walkTree({ fs, gitdir: repos.gitdirFor(params.owner, params.repo), prefix: '', out }, oid);
    return jsonResponse({ sha: oid, tree: out, truncated: false });
  } catch {
    return errorResponse(404, 'not_found');
  }
}

function compareResponse(context: GitstubRequestContext, comparison: Comparison): Response {
  const { mergeBaseSha, headSha, commits, files } = comparison;
  const body = {
    merge_base_commit: { sha: mergeBaseSha },
    commits,
    total_commits: commits.length,
    files,
  };
  const etag = `"${mergeBaseSha}:${headSha}:${commits.length}:${files.length}"`;
  const headers: Record<string, string> = { 'Cache-Control': 'no-cache', ETag: etag };
  if (context.request.headers.get('If-None-Match') === etag) {
    return new Response(null, { status: 304, headers });
  }
  return new Response(JSON.stringify(body), {
    status: 200,
    headers: { ...headers, 'Content-Type': 'application/json' },
  });
}

async function handleCompare(context: GitstubRequestContext, repos: GitstubStore): Promise<Response> {
  const params = repoParams(context);
  if (params instanceof Response) return params;
  const range = context.params.range ?? '';
  const separator = range.indexOf('...');
  const base = separator === -1 ? '' : range.slice(0, separator);
  const head = separator === -1 ? '' : range.slice(separator + 3);
  if (!base || !head) return errorResponse(400, 'invalid_request');
  try {
    const fs = storeFs(repos);
    const gitdir = repos.gitdirFor(params.owner, params.repo);
    const [baseSha, headSha] = await Promise.all([
      resolveOid(fs, gitdir, base),
      resolveOid(fs, gitdir, head),
    ]);
    const bases = await git.findMergeBase({ fs, gitdir, oids: [baseSha, headSha] });
    const mergeBaseSha = bases.find((oid): oid is string => typeof oid === 'string');
    if (!mergeBaseSha) return errorResponse(404, 'not_found');

    const [commits, baseFiles, headFiles] = await Promise.all([
      newCommits(fs, gitdir, baseSha, headSha),
      commitFiles(fs, gitdir, mergeBaseSha),
      commitFiles(fs, gitdir, headSha),
    ]);
    return compareResponse(context, {
      mergeBaseSha,
      headSha,
      commits,
      files: changedFiles(baseFiles, headFiles),
    });
  } catch {
    return errorResponse(404, 'not_found');
  }
}

async function handlePull(
  context: GitstubRequestContext,
  repos: GitstubStore,
  stateStore: GitstubStateStore,
): Promise<Response> {
  const params = repoParams(context);
  if (params instanceof Response) return params;
  const raw = context.params.number ?? '';
  const number = Number.parseInt(raw, 10);
  if (!/^\d+$/.test(raw) || number < 1) return errorResponse(404, 'not_found');
  const state = await stateStore.load();
  const pull = state.pulls.find(
    (entry) => entry.owner === params.owner && entry.repo === params.repo && entry.number === number,
  );
  if (!pull) return errorResponse(404, 'not_found');
  const head = splitHead(pull.head, params.owner);
  const headSha = SHA_PATTERN.test(head.branch)
    ? head.branch
    : await repos.branchSha(head.owner, params.repo, head.branch);
  if (!headSha) return errorResponse(404, 'not_found');
  return jsonResponse({
    number: pull.number,
    title: pull.title,
    body: pull.body,
    html_url: pull.url,
    state: pull.state === 'merged' ? 'closed' : pull.state,
    head: { sha: headSha, ref: head.branch },
    base: { ref: pull.base },
  });
}

async function handleTags(context: GitstubRequestContext, repos: GitstubStore): Promise<Response> {
  const params = repoParams(context);
  if (params instanceof Response) return params;
  try {
    const fs = storeFs(repos);
    const gitdir = repos.gitdirFor(params.owner, params.repo);
    const tags: Array<{ name: string; timestamp: number; commit: { sha: string } }> = [];
    for (const name of await git.listTags({ fs, gitdir })) {
      const sha = await resolveOid(fs, gitdir, name);
      const { commit } = await git.readCommit({ fs, gitdir, oid: sha });
      tags.push({ name, timestamp: commit.committer.timestamp, commit: { sha } });
    }
    tags.sort(
      (left, right) => right.timestamp - left.timestamp || left.name.localeCompare(right.name),
    );
    return jsonResponse(tags.map(({ name, commit }) => ({ name, commit })));
  } catch {
    return errorResponse(404, 'not_found');
  }
}

async function handleRaw(context: GitstubRequestContext, repos: GitstubStore): Promise<Response> {
  if (context.url.host !== RAW_HOST) return errorResponse(404, 'not_found');
  const params = repoParams(context);
  if (params instanceof Response) return params;
  try {
    const fs = storeFs(repos);
    const gitdir = repos.gitdirFor(params.owner, params.repo);
    const oid = await resolveOid(fs, gitdir, context.params.sha ?? '');
    const { blob } = await git.readBlob({ fs, gitdir, oid, filepath: context.params.path ?? '' });
    return new Response(new TextDecoder().decode(blob), {
      status: 200,
      headers: { 'Content-Type': 'text/plain; charset=utf-8', ETag: `"${oid}"` },
    });
  } catch {
    return errorResponse(404, 'not_found');
  }
}

/**
 * Build the public GitHub API and raw-content routes of the gitstub.
 * @param repos - Repository store the routes act on.
 * @param store - Persistent state store holding pull requests.
 * @returns Routes serving the fake api.github.com and raw content endpoints.
 */
export function publicRoutes(repos: GitstubStore, store: GitstubStateStore): GitstubRoute[] {
  const repo = `${REPOS_PATH}/{owner}/{repo}`;
  return [
    { method: 'GET', pattern: `${repo}/commits/{ref}`, handler: (c) => handleCommit(c, repos) },
    { method: 'GET', pattern: `${repo}/git/trees/{sha}`, handler: (c) => handleTree(c, repos) },
    { method: 'GET', pattern: `${repo}/compare/{range}`, handler: (c) => handleCompare(c, repos) },
    { method: 'GET', pattern: `${repo}/pulls/{number}`, handler: (c) => handlePull(c, repos, store) },
    { method: 'GET', pattern: `${repo}/tags`, handler: (c) => handleTags(c, repos) },
    { method: 'GET', pattern: '/{owner}/{repo}/{sha}/{path...}', handler: (c) => handleRaw(c, repos) },
  ];
}
