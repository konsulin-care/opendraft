/**
 * Gitstub merge routes mirroring the Go handlers in
 * `apps/bff/internal/httpapi/merge.go` and `suggestions.go`. The JSON and
 * stable error codes match the BFF so the real clients behave identically.
 */

import { mergeExternalBranch, pushPreparedCommit } from '@opendraft/git';
import type { GitstubRepoRef, GitstubStore } from '@opendraft/git';
import type { GitstubRequestContext, GitstubRoute } from './router';
import { errorResponse, jsonResponse } from './router';
import type { GitstubPersona, GitstubPull } from './state';
import { activePersona } from './state';

/** Path of the repository collection. */
const REPOS_PATH = '/@api/repos';

/** Default branch of every gitstub repository. */
const DEFAULT_BRANCH = 'main';

/** Owner of the showcase upstream repositories. */
const DEMO_LAB_OWNER = 'demo-lab';

/** Owner login pattern, mirroring the Go `pathOwnerPattern`. */
const OWNER_PATTERN = /^[A-Za-z0-9-]{1,39}$/;

/** Repository name pattern, mirroring the Go `pathRepoPattern`. */
const REPO_PATTERN = /^[A-Za-z0-9._-]{1,100}$/;

/** Head and base ref pattern, mirroring the Go `headBasePattern`. */
const HEAD_BASE_PATTERN = /^[A-Za-z0-9._/:-]{1,255}$/;

/** Full commit sha pattern, mirroring the Go `mergeSHAPattern`. */
const SHA_PATTERN = /^[0-9a-fA-F]{40}$/;

/** Pull request merge body. */
interface MergePullBody {
  /** Head commit sha the user saw. */
  sha: string;
}

/** Upstream merge body. */
interface MergeUpstreamBody {
  /** Branch of the fork to update. */
  branch: string;
}

/** Resolve the active persona or answer 401 `unauthenticated`. */
async function requirePersona(
  context: GitstubRequestContext,
): Promise<GitstubPersona | Response> {
  const state = await context.store.load();
  const persona = activePersona(state);
  if (!persona) return errorResponse(401, 'unauthenticated');
  return persona;
}

/** Answer 400 with the invalid field, mirroring `writeInvalidRequest`. */
function invalidRequest(field: string): Response {
  return jsonResponse({ error: 'invalid_request', field }, 400);
}

/** Read a JSON request body, returning null when it cannot be decoded. */
async function readBody<T>(request: Request): Promise<T | null> {
  try {
    return (await request.json()) as T;
  } catch {
    return null;
  }
}

/** Validate the owner and repository path parameters. */
function repoParams(
  context: GitstubRequestContext,
): { owner: string; repo: string } | Response {
  const { owner, repo } = context.params;
  if (!owner || !OWNER_PATTERN.test(owner)) return invalidRequest('owner');
  if (!repo || repo === '.' || repo === '..' || !REPO_PATTERN.test(repo)) {
    return invalidRequest('repo');
  }
  return { owner, repo };
}

/** Validate the pull request number path parameter. */
function pullNumber(context: GitstubRequestContext): number | Response {
  const raw = context.params.number ?? '';
  const number = Number.parseInt(raw, 10);
  if (!/^\d+$/.test(raw) || number < 1) return invalidRequest('number');
  return number;
}

/** Split a head ref into owner and branch, using the fallback without a prefix. */
function splitHead(head: string, fallbackOwner: string): { owner: string; branch: string } {
  const index = head.indexOf(':');
  if (index === -1) return { owner: fallbackOwner, branch: head };
  return { owner: head.slice(0, index), branch: head.slice(index + 1) };
}

/** Build the author identity of a persona. */
function authorFor(persona: GitstubPersona) {
  return { name: persona.name || persona.login, email: `${persona.login}@example.com` };
}

/** Find the pull request addressed by the route. */
function findPull(
  pulls: readonly GitstubPull[],
  owner: string,
  repo: string,
  number: number,
): GitstubPull | undefined {
  return pulls.find(
    (pull) => pull.owner === owner && pull.repo === repo && pull.number === number,
  );
}

/** Resolve the upstream repository of a fork in the store. */
async function findUpstream(
  repos: GitstubStore,
  owner: string,
  repo: string,
): Promise<GitstubRepoRef | null> {
  if (owner !== DEMO_LAB_OWNER && (await repos.has(DEMO_LAB_OWNER, repo))) {
    return { owner: DEMO_LAB_OWNER, repo };
  }
  const candidates = (await repos.list()).filter(
    (entry) => entry.repo === repo && entry.owner !== owner,
  );
  return candidates[0] ?? null;
}

/** Handler for `POST /@api/repos/{owner}/{repo}/pulls/{number}/merge`. */
async function handleMergePull(
  context: GitstubRequestContext,
  repos: GitstubStore,
): Promise<Response> {
  const persona = await requirePersona(context);
  if (persona instanceof Response) return persona;
  const params = repoParams(context);
  if (params instanceof Response) return params;
  const number = pullNumber(context);
  if (number instanceof Response) return number;

  const body = await readBody<Partial<MergePullBody>>(context.request);
  if (!body || typeof body.sha !== 'string' || !SHA_PATTERN.test(body.sha)) {
    return invalidRequest('sha');
  }

  const state = await context.store.load();
  const pull = findPull(state.pulls, params.owner, params.repo, number);
  if (!pull) return errorResponse(404, 'not_found');

  const head = splitHead(pull.head, pull.owner);
  const headRepo: GitstubRepoRef = { owner: head.owner, repo: pull.repo };
  const baseRepo: GitstubRepoRef = { owner: pull.owner, repo: pull.repo };

  if (state.flags.moveHeadBeforeMerge) {
    await pushPreparedCommit(repos, headRepo, head.branch, {
      message: 'Prepared change while review was open',
      author: authorFor(persona),
    });
  }

  const actualHead = await repos.branchSha(head.owner, pull.repo, head.branch);
  if (!actualHead) return errorResponse(409, 'not_mergeable');
  if (actualHead !== body.sha) return errorResponse(409, 'head_moved');

  const result = await mergeExternalBranch(repos, baseRepo, {
    source: headRepo,
    branch: head.branch,
    base: pull.base,
    message: `Merge pull request #${pull.number} from ${head.owner}:${head.branch}`,
    author: authorFor(persona),
  });
  if (result.kind === 'conflict') return errorResponse(409, 'not_mergeable');

  pull.state = 'merged';
  await context.store.save(state);
  return jsonResponse({ sha: result.sha, merged: true });
}

/** Handler for `POST /@api/repos/{owner}/{repo}/merge-upstream`. */
async function handleMergeUpstream(
  context: GitstubRequestContext,
  repos: GitstubStore,
): Promise<Response> {
  const persona = await requirePersona(context);
  if (persona instanceof Response) return persona;
  const params = repoParams(context);
  if (params instanceof Response) return params;

  const body = await readBody<Partial<MergeUpstreamBody>>(context.request);
  if (!body || typeof body.branch !== 'string' || !HEAD_BASE_PATTERN.test(body.branch)) {
    return invalidRequest('branch');
  }

  const upstream = await findUpstream(repos, params.owner, params.repo);
  if (!upstream) return errorResponse(404, 'not_found');

  const result = await mergeExternalBranch(
    repos,
    { owner: params.owner, repo: params.repo },
    {
      source: upstream,
      branch: DEFAULT_BRANCH,
      base: body.branch,
      message: `Merge upstream ${DEFAULT_BRANCH} into ${body.branch}`,
      author: authorFor(persona),
    },
  );
  if (result.kind === 'conflict') return errorResponse(409, 'conflict');

  return jsonResponse({ merged: true });
}

/**
 * Build the pull request merge and upstream sync routes of the gitstub.
 * @param repos - Repository store the routes act on.
 * @returns Routes serving the fake merge endpoints.
 */
export function mergeRoutes(repos: GitstubStore): GitstubRoute[] {
  return [
    {
      method: 'POST',
      pattern: `${REPOS_PATH}/{owner}/{repo}/pulls/{number}/merge`,
      handler: (context) => handleMergePull(context, repos),
    },
    {
      method: 'POST',
      pattern: `${REPOS_PATH}/{owner}/{repo}/merge-upstream`,
      handler: (context) => handleMergeUpstream(context, repos),
    },
  ];
}
