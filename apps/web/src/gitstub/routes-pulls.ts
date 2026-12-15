/**
 * Gitstub pull request, fork and repository routes mirroring the Go handlers
 * in `apps/bff/internal/httpapi` so the real bff clients behave identically.
 */

import type { GitstubStore } from '@opendraft/git';
import type { GitstubRequestContext, GitstubRoute } from './router';
import { errorResponse, jsonResponse } from './router';
import type { GitstubPersona, GitstubPull } from './state';
import { activePersona } from './state';

/** Path of the repository collection. */
const REPOS_PATH = '/@api/repos';

/** Default branch reported for every gitstub repository. */
const DEFAULT_BRANCH = 'main';

/** Maximum pull request title length in runes, mirroring the Go handler. */
const MAX_TITLE_LENGTH = 256;

/** Owner login pattern, mirroring the Go `pathOwnerPattern`. */
const OWNER_PATTERN = /^[A-Za-z0-9-]{1,39}$/;

/** Repository name pattern, mirroring the Go `pathRepoPattern`. */
const REPO_PATTERN = /^[A-Za-z0-9._-]{1,100}$/;

/** Head and base ref pattern, mirroring the Go `headBasePattern`. */
const HEAD_BASE_PATTERN = /^[A-Za-z0-9._/:-]{1,255}$/;

/** Pull request creation body. */
interface CreatePullBody {
  /** Pull request title. */
  title: string;
  /** Head branch, optionally `owner:branch`. */
  head: string;
  /** Base branch. */
  base: string;
  /** Pull request body. */
  body: string;
}

/** Repository creation body. */
interface CreateRepoBody {
  /** Owner login the repository is created under. */
  owner: string;
  /** Repository name. */
  name: string;
  /** Visibility, `public` or `private`. */
  visibility: string;
  /** Optional description. */
  description?: string;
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

/** Split a head ref into owner and branch, using the fallback without a prefix. */
function splitHead(head: string, fallbackOwner: string): { owner: string; branch: string } {
  const index = head.indexOf(':');
  if (index === -1) return { owner: fallbackOwner, branch: head };
  return { owner: head.slice(0, index), branch: head.slice(index + 1) };
}

/** Resolve the head commit sha of a pull request ref, or undefined. */
async function headShaFor(
  repos: GitstubStore,
  owner: string,
  repo: string,
  head: string,
): Promise<string | undefined> {
  const parsed = splitHead(head, owner);
  const sha = await repos.branchSha(parsed.owner, repo, parsed.branch);
  return sha ?? undefined;
}

/**
 * Build the HTML URL of a pull request.
 * @param owner - Repository owner.
 * @param repo - Repository name.
 * @param number - Pull request number.
 * @returns Browser URL of the pull request.
 */
function pullUrl(owner: string, repo: string, number: number): string {
  return `https://github.com/${owner}/${repo}/pull/${number}`;
}

/**
 * Read and validate a pull request creation body.
 * @param request - Incoming request.
 * @returns The validated body, or a 400 response naming the invalid field.
 */
async function readCreatePullBody(request: Request): Promise<CreatePullBody | Response> {
  const body = await readBody<Record<string, unknown>>(request);
  if (!body) return invalidRequest('title');

  const title = body.title;
  if (typeof title !== 'string' || [...title].length < 1 || [...title].length > MAX_TITLE_LENGTH) {
    return invalidRequest('title');
  }

  const head = body.head;
  if (typeof head !== 'string' || !HEAD_BASE_PATTERN.test(head)) return invalidRequest('head');

  const base = body.base;
  if (typeof base !== 'string' || !HEAD_BASE_PATTERN.test(base)) return invalidRequest('base');

  return {
    title,
    head,
    base,
    body: typeof body.body === 'string' ? body.body : '',
  };
}

/** Handler for `POST /@api/repos/{owner}/{repo}/pulls`. */
async function handleCreatePull(context: GitstubRequestContext): Promise<Response> {
  const persona = await requirePersona(context);
  if (persona instanceof Response) return persona;

  const { owner, repo } = context.params;
  if (!owner || !OWNER_PATTERN.test(owner)) return invalidRequest('owner');
  if (!repo || repo === '.' || repo === '..' || !REPO_PATTERN.test(repo)) {
    return invalidRequest('repo');
  }

  const body = await readCreatePullBody(context.request);
  if (body instanceof Response) return body;

  const state = await context.store.load();
  const number = state.nextPull;
  const pull: GitstubPull = {
    number,
    owner,
    repo,
    title: body.title,
    body: typeof body.body === 'string' ? body.body : '',
    head: body.head,
    base: body.base,
    url: pullUrl(owner, repo, number),
    state: 'open',
    author: persona.login,
    createdAt: new Date().toISOString(),
  };
  state.nextPull = number + 1;
  state.pulls.push(pull);
  await context.store.save(state);

  return jsonResponse({ number, url: pull.url }, 201);
}

/** Handler for `GET /@api/repos/{owner}/{repo}/pulls` with a head query. */
async function handleFindPull(
  context: GitstubRequestContext,
  repos: GitstubStore,
): Promise<Response> {
  const persona = await requirePersona(context);
  if (persona instanceof Response) return persona;

  const { owner, repo } = context.params;
  if (!owner || !OWNER_PATTERN.test(owner)) return invalidRequest('owner');
  if (!repo || repo === '.' || repo === '..' || !REPO_PATTERN.test(repo)) {
    return invalidRequest('repo');
  }

  const head = context.url.searchParams.get('head');
  if (!head || !HEAD_BASE_PATTERN.test(head)) return invalidRequest('head');

  const state = await context.store.load();
  const matches = state.pulls
    .filter((pull) => pull.owner === owner && pull.repo === repo && pull.head === head)
    .sort((left, right) => right.number - left.number);
  const pull = matches[0];
  if (!pull) return errorResponse(404, 'not_found');

  const headSha = await headShaFor(repos, owner, repo, pull.head);
  return jsonResponse({
    number: pull.number,
    url: pull.url,
    state: pull.state,
    reviewState: 'none',
    ...(headSha ? { headSha } : {}),
  });
}

/** Handler for `POST /@api/repos/{owner}/{repo}/forks`. */
async function handleFork(
  context: GitstubRequestContext,
  repos: GitstubStore,
): Promise<Response> {
  const persona = await requirePersona(context);
  if (persona instanceof Response) return persona;

  const { owner, repo } = context.params;
  if (!owner || !OWNER_PATTERN.test(owner)) return invalidRequest('owner');
  if (!repo || repo === '.' || repo === '..' || !REPO_PATTERN.test(repo)) {
    return invalidRequest('repo');
  }

  const fork = await repos.fork(owner, repo, persona.login);
  if (!fork) return errorResponse(404, 'not_found');

  return jsonResponse(
    { owner: fork.owner, repo: fork.repo, defaultBranch: fork.defaultBranch },
    202,
  );
}

/** Handler for `POST /@api/repos`. */
async function handleCreateRepo(
  context: GitstubRequestContext,
  repos: GitstubStore,
): Promise<Response> {
  const persona = await requirePersona(context);
  if (persona instanceof Response) return persona;

  const body = await readBody<CreateRepoBody>(context.request);
  if (!body) return invalidRequest('owner');
  if (typeof body.owner !== 'string' || !OWNER_PATTERN.test(body.owner)) {
    return invalidRequest('owner');
  }
  if (typeof body.name !== 'string' || body.name === '.' || body.name === '..' || !REPO_PATTERN.test(body.name)) {
    return invalidRequest('name');
  }
  if (body.visibility !== 'public' && body.visibility !== 'private') {
    return invalidRequest('visibility');
  }
  if (body.owner.toLowerCase() !== persona.login.toLowerCase()) {
    return errorResponse(403, 'forbidden');
  }

  if (await repos.has(body.owner, body.name)) {
    return errorResponse(409, 'name_taken');
  }
  await repos.init(body.owner, body.name, DEFAULT_BRANCH);

  return jsonResponse(
    {
      owner: body.owner,
      name: body.name,
      htmlUrl: `https://github.com/${body.owner}/${body.name}`,
      defaultBranch: DEFAULT_BRANCH,
    },
    201,
  );
}

/**
 * Build the pull request, fork and repository routes of the gitstub.
 * @param repos - Repository store the routes act on.
 * @returns Routes serving the fake repository REST endpoints.
 */
export function pullRoutes(repos: GitstubStore): GitstubRoute[] {
  return [
    { method: 'POST', pattern: `${REPOS_PATH}`, handler: (context) => handleCreateRepo(context, repos) },
    {
      method: 'POST',
      pattern: `${REPOS_PATH}/{owner}/{repo}/pulls`,
      handler: handleCreatePull,
    },
    {
      method: 'GET',
      pattern: `${REPOS_PATH}/{owner}/{repo}/pulls`,
      handler: (context) => handleFindPull(context, repos),
    },
    {
      method: 'POST',
      pattern: `${REPOS_PATH}/{owner}/{repo}/forks`,
      handler: (context) => handleFork(context, repos),
    },
  ];
}
