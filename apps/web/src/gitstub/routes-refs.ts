/**
 * Gitstub ref routes: compare, tags and branch listing/deletion.
 *
 * The JSON and stable error codes mirror the Go handlers in
 * `apps/bff/internal/httpapi/compare.go`, `tags.go`, `suggestions.go` and
 * `branch_delete.go` so the real bff clients behave identically.
 */

import { compareRefs } from '@opendraft/git';
import type { GitstubStore } from '@opendraft/git';
import type { GitstubRequestContext, GitstubRoute } from './router';
import { errorResponse, jsonResponse } from './router';
import type { GitstubPersona } from './state';
import { activePersona } from './state';

/** Path of the repository collection. */
const REPOS_PATH = '/@api/repos';

/** Owner login pattern, mirroring the Go `pathOwnerPattern`. */
const OWNER_PATTERN = /^[A-Za-z0-9-]{1,39}$/;

/** Repository name pattern, mirroring the Go `pathRepoPattern`. */
const REPO_PATTERN = /^[A-Za-z0-9._-]{1,100}$/;

/** Head and base ref pattern, mirroring the Go `headBasePattern`. */
const HEAD_BASE_PATTERN = /^[A-Za-z0-9._/:-]{1,255}$/;

/** Semver release tag pattern, mirroring the Go `tagNamePattern`. */
const TAG_PATTERN = /^v\d+\.\d+\.\d+$/;

/** Full lowercase commit sha pattern, mirroring the Go `tagSHAPattern`. */
const TAG_SHA_PATTERN = /^[0-9a-f]{40}$/;

/** Branch prefix pattern, mirroring the Go `branchPrefixPattern`. */
const BRANCH_PREFIX_PATTERN =
  /^(opendraft\/[A-Za-z0-9._/-]{1,200}|od-[A-Za-z0-9-]{1,39}(\/[A-Za-z0-9._/-]{0,200})?)$/;

/** Deletable branch suffix pattern, mirroring the Go `branchSuffixPattern`. */
const BRANCH_SUFFIX_PATTERN = /^[A-Za-z0-9._/-]{1,200}$/;

/** Cache header shared by compare answers, mirroring `compareNoCache`. */
const COMPARE_NO_CACHE = 'no-cache';

/** Compare response body mirroring the Go `compareResponse`. */
interface CompareBody {
  /** Current head sha of the base ref. */
  upstreamSha: string;
  /** Merge base shared by both refs. */
  mergeBaseSha: string;
  /** Commits the head is behind the base. */
  behindBy: number;
  /** Commits the head is ahead of the base. */
  aheadBy: number;
}

/** Tag creation body mirroring the Go `createTagBody`. */
interface CreateTagBody {
  /** Release tag name. */
  tag: string;
  /** Full commit sha the tag points at. */
  sha: string;
  /** Annotated tag message. */
  message?: string;
}

/** One branch ref in the branches answer. */
interface BranchRefBody {
  /** Branch name. */
  name: string;
  /** Branch head sha. */
  sha: string;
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

/** Split a head ref into owner and branch, using the fallback without a prefix. */
function splitHead(head: string, fallbackOwner: string): { owner: string; branch: string } {
  const index = head.indexOf(':');
  if (index === -1) return { owner: fallbackOwner, branch: head };
  return { owner: head.slice(0, index), branch: head.slice(index + 1) };
}

/**
 * Check whether a branch belongs to a persona's own suggestion namespace.
 * @param branch - Full branch name.
 * @param login - Login of the signed-in persona.
 * @returns True when the branch is deletable by that persona.
 */
function allowedBranchForLogin(branch: string, login: string): boolean {
  if (!login) return false;
  const lower = branch.toLowerCase();
  for (const prefix of [`od-${login.toLowerCase()}/`, `opendraft/${login.toLowerCase()}/`]) {
    if (!lower.startsWith(prefix)) continue;
    const suffix = branch.slice(prefix.length);
    if (!BRANCH_SUFFIX_PATTERN.test(suffix)) return false;
    return suffix.split('/').every((part) => part !== '' && part !== '.' && part !== '..');
  }
  return false;
}

/**
 * Build a stable ETag for a compare answer.
 * @param body - Compare response body.
 * @returns Quoted ETag value.
 */
function compareEtag(compare: Awaited<ReturnType<typeof compareRefs>>, upstreamSha: string): string {
  return `"${upstreamSha}:${compare.mergeBaseSha}:${compare.aheadBy}:${compare.behindBy}"`;
}

/** Handler for `GET /@api/repos/{owner}/{repo}/compare?base=&head=`. */
async function handleCompare(
  context: GitstubRequestContext,
  repos: GitstubStore,
): Promise<Response> {
  const persona = await requirePersona(context);
  if (persona instanceof Response) return persona;
  const params = repoParams(context);
  if (params instanceof Response) return params;
  const base = context.url.searchParams.get('base') ?? '';
  if (!HEAD_BASE_PATTERN.test(base)) return invalidRequest('base');
  const head = context.url.searchParams.get('head') ?? '';
  if (!HEAD_BASE_PATTERN.test(head)) return invalidRequest('head');
  const parsed = splitHead(head, params.owner);
  const headRef = parsed.owner === params.owner ? parsed.branch : head;
  let compare: Awaited<ReturnType<typeof compareRefs>>;
  try {
    compare = await compareRefs(
      repos,
      { owner: params.owner, repo: params.repo },
      base,
      headRef,
    );
  } catch {
    return errorResponse(404, 'not_found');
  }
  const upstreamSha =
    (await repos.branchSha(params.owner, params.repo, base)) ?? compare.mergeBaseSha;
  const etag = compareEtag(compare, upstreamSha);
  const headers: Record<string, string> = {
    'Cache-Control': COMPARE_NO_CACHE,
    ETag: etag,
  };
  if (context.request.headers.get('If-None-Match') === etag) {
    return new Response(null, { status: 304, headers });
  }
  const body: CompareBody = {
    upstreamSha,
    mergeBaseSha: compare.mergeBaseSha,
    behindBy: compare.behindBy,
    aheadBy: compare.aheadBy,
  };
  return new Response(JSON.stringify(body), {
    status: 200,
    headers: { ...headers, 'Content-Type': 'application/json' },
  });
}

/** Handler for `POST /@api/repos/{owner}/{repo}/tags`. */
async function handleCreateTag(
  context: GitstubRequestContext,
  repos: GitstubStore,
): Promise<Response> {
  const persona = await requirePersona(context);
  if (persona instanceof Response) return persona;
  const params = repoParams(context);
  if (params instanceof Response) return params;

  const body = await readBody<Partial<CreateTagBody>>(context.request);
  if (!body) return invalidRequest('tag');
  if (typeof body.tag !== 'string' || !TAG_PATTERN.test(body.tag)) {
    return invalidRequest('tag');
  }
  if (typeof body.sha !== 'string' || !TAG_SHA_PATTERN.test(body.sha)) {
    return invalidRequest('sha');
  }

  const created = await repos.createTag(params.owner, params.repo, body.tag, body.sha);
  if (!created) return errorResponse(409, 'tag_exists');
  return jsonResponse({ tag: body.tag, sha: body.sha }, 201);
}

/** Handler for `GET /@api/repos/{owner}/{repo}/branches?prefix=`. */
async function handleBranches(
  context: GitstubRequestContext,
  repos: GitstubStore,
): Promise<Response> {
  const persona = await requirePersona(context);
  if (persona instanceof Response) return persona;
  const params = repoParams(context);
  if (params instanceof Response) return params;

  const prefix = context.url.searchParams.get('prefix') ?? '';
  if (!BRANCH_PREFIX_PATTERN.test(prefix)) return invalidRequest('prefix');

  const branches = await repos.listBranches(params.owner, params.repo);
  const refs: BranchRefBody[] = branches
    .filter((branch) => branch.name.startsWith(prefix))
    .map((branch) => ({ name: branch.name, sha: branch.sha }));
  return jsonResponse(refs);
}

/** Handler for `DELETE /@api/repos/{owner}/{repo}/branches/{branch...}`. */
async function handleDeleteBranch(
  context: GitstubRequestContext,
  repos: GitstubStore,
): Promise<Response> {
  const persona = await requirePersona(context);
  if (persona instanceof Response) return persona;
  const params = repoParams(context);
  if (params instanceof Response) return params;

  const branch = context.params.branch ?? '';
  if (!allowedBranchForLogin(branch, persona.login)) return invalidRequest('branch');

  await repos.deleteBranch(params.owner, params.repo, branch);
  return new Response(null, { status: 204 });
}

/**
 * Build the compare, tag and branch routes of the gitstub.
 * @param repos - Repository store the routes act on.
 * @returns Routes serving the fake ref REST endpoints.
 */
export function refRoutes(repos: GitstubStore): GitstubRoute[] {
  return [
    {
      method: 'GET',
      pattern: `${REPOS_PATH}/{owner}/{repo}/compare`,
      handler: (context) => handleCompare(context, repos),
    },
    {
      method: 'POST',
      pattern: `${REPOS_PATH}/{owner}/{repo}/tags`,
      handler: (context) => handleCreateTag(context, repos),
    },
    {
      method: 'GET',
      pattern: `${REPOS_PATH}/{owner}/{repo}/branches`,
      handler: (context) => handleBranches(context, repos),
    },
    {
      method: 'DELETE',
      pattern: `${REPOS_PATH}/{owner}/{repo}/branches/{branch...}`,
      handler: (context) => handleDeleteBranch(context, repos),
    },
  ];
}
