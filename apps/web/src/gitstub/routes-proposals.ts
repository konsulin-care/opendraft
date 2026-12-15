/**
 * Gitstub proposal and review round routes mirroring the Go handlers in
 * `apps/bff/internal/httpapi/proposals.go` and `pulls_round.go`. The JSON
 * matches the BFF so the real clients behave identically against the demo.
 */

import { findMergeBaseDeepening, LocalRepo } from '@opendraft/git';
import type { GitstubStore } from '@opendraft/git';
import type { GitstubRequestContext, GitstubRoute } from './router';
import { errorResponse, jsonResponse } from './router';
import type { GitstubPersona, GitstubPull } from './state';
import { activePersona } from './state';

type GitFs = Parameters<typeof findMergeBaseDeepening>[0];

const REPOS_PATH = '/@api/repos';
const OWNER_PATTERN = /^[A-Za-z0-9-]{1,39}$/;
const REPO_PATTERN = /^[A-Za-z0-9._-]{1,100}$/;
const REVIEWER_PATTERN = /^[A-Za-z0-9](?:[A-Za-z0-9-]{0,38})$/;
const HISTORY_DIR = '/.gitstub-history';

/** Pull request carrying an optional round recorded by the fake upstream. */
interface RoundPull extends GitstubPull {
  reviewers?: string[];
}

/** Review round request body. */
interface RoundBody {
  body: string;
  reviewers: string[];
}

async function requirePersona(context: GitstubRequestContext): Promise<GitstubPersona | Response> {
  const state = await context.store.load();
  return activePersona(state) ?? errorResponse(401, 'unauthenticated');
}

function invalidRequest(field: string): Response {
  return jsonResponse({ error: 'invalid_request', field }, 400);
}

async function readBody<T>(request: Request): Promise<T | null> {
  try {
    return (await request.json()) as T;
  } catch {
    return null;
  }
}

function repoParams(context: GitstubRequestContext): { owner: string; repo: string } | Response {
  const { owner, repo } = context.params;
  if (!owner || !OWNER_PATTERN.test(owner)) return invalidRequest('owner');
  if (!repo || repo === '.' || repo === '..' || !REPO_PATTERN.test(repo)) {
    return invalidRequest('repo');
  }
  return { owner, repo };
}

function pullNumber(context: GitstubRequestContext): number | Response {
  const raw = context.params.number ?? '';
  const number = Number.parseInt(raw, 10);
  if (!/^\d+$/.test(raw) || number < 1) return invalidRequest('number');
  return number;
}

function splitHead(head: string, fallbackOwner: string): { owner: string; branch: string } {
  const index = head.indexOf(':');
  if (index === -1) return { owner: fallbackOwner, branch: head };
  return { owner: head.slice(0, index), branch: head.slice(index + 1) };
}

function withGitFs(fs: GitFs): GitFs {
  const source = (fs as unknown as { promises: Record<string, unknown> }).promises;
  const readFile = (source.readFile as (path: string, options?: unknown) => Promise<unknown>).bind(
    source,
  );
  const promises = new Proxy(source, {
    get(target, property) {
      if (property === 'readFile') {
        return (path: string, options?: unknown) =>
          readFile(path, typeof options === 'string' ? { encoding: options } : options);
      }
      const value = Reflect.get(target, property, target);
      return typeof value === 'function' ? value.bind(target) : value;
    },
  });
  return { promises } as unknown as GitFs;
}

async function useGitdir(fs: GitFs, gitdir: string): Promise<void> {
  const historyFs = fs as unknown as {
    promises: {
      writeFile(path: string, data: string): Promise<unknown>;
      mkdir(path: string, options?: { recursive?: boolean }): Promise<unknown>;
    };
  };
  await historyFs.promises.mkdir(HISTORY_DIR, { recursive: true });
  await historyFs.promises.writeFile(`${HISTORY_DIR}/.git`, `gitdir: ${gitdir}\n`);
}

async function mergeBase(
  fs: GitFs,
  gitdir: string,
  headSha: string,
  baseSha: string,
): Promise<string | undefined> {
  try {
    await useGitdir(fs, gitdir);
    const gitFs = withGitFs(fs);
    return await findMergeBaseDeepening(gitFs, HISTORY_DIR, headSha, baseSha, async () => undefined, 0);
  } catch {
    return undefined;
  }
}

/**
 * List commits reachable from the head but not the base, oldest first.
 * The bare HEAD is pointed at the head for the read and restored afterwards.
 */
async function commitsBetween(
  fs: GitFs,
  gitdir: string,
  headSha: string,
  baseSha: string,
): Promise<string[]> {
  const historyFs = fs as unknown as {
    promises: {
      readFile(path: string, options: { encoding: 'utf8' }): Promise<string>;
      writeFile(path: string, data: string): Promise<unknown>;
    };
  };
  const headPath = `${gitdir}/HEAD`;
  let original: string;
  try {
    original = await historyFs.promises.readFile(headPath, { encoding: 'utf8' });
  } catch {
    return [];
  }
  try {
    await useGitdir(fs, gitdir);
    await historyFs.promises.writeFile(headPath, `${headSha}\n`);
    return await new LocalRepo(withGitFs(fs), HISTORY_DIR).unpushed(baseSha);
  } catch {
    return [];
  } finally {
    await historyFs.promises.writeFile(headPath, original);
  }
}

async function buildProposal(
  repos: GitstubStore,
  fs: GitFs,
  pull: RoundPull,
): Promise<Record<string, unknown> | null> {
  const head = splitHead(pull.head, pull.owner);
  const headSha = await repos.branchSha(head.owner, pull.repo, head.branch);
  if (!headSha) return null;
  const baseTip = await repos.branchSha(pull.owner, pull.repo, pull.base);
  const headGitdir = repos.gitdirFor(head.owner, pull.repo);
  const baseSha =
    baseTip === null
      ? undefined
      : ((await mergeBase(fs, headGitdir, headSha, baseTip)) ??
        (await mergeBase(fs, repos.gitdirFor(pull.owner, pull.repo), headSha, baseTip)));
  return {
    number: pull.number,
    title: pull.title,
    author: pull.author,
    headRef: head.branch,
    headLabel: `${head.owner}:${head.branch}`,
    headSha,
    ...(baseSha ? { baseSha } : {}),
    url: pull.url,
    body: pull.body,
    reviewers: pull.reviewers ?? [],
  };
}

function findPull(
  state: { pulls: GitstubPull[] },
  owner: string,
  repo: string,
  number: number,
): RoundPull | undefined {
  return state.pulls.find(
    (entry) => entry.owner === owner && entry.repo === repo && entry.number === number,
  ) as RoundPull | undefined;
}

async function handleProposals(
  context: GitstubRequestContext,
  repos: GitstubStore,
  fs: GitFs,
): Promise<Response> {
  const persona = await requirePersona(context);
  if (persona instanceof Response) return persona;
  const params = repoParams(context);
  if (params instanceof Response) return params;
  const state = await context.store.load();
  const pulls = state.pulls
    .filter(
      (pull) => pull.owner === params.owner && pull.repo === params.repo && pull.state === 'open',
    )
    .sort((left, right) => right.number - left.number);
  const proposals: Record<string, unknown>[] = [];
  for (const pull of pulls) {
    const proposal = await buildProposal(repos, fs, pull);
    if (proposal) proposals.push(proposal);
  }
  return jsonResponse(proposals);
}

async function handleProposalCommits(
  context: GitstubRequestContext,
  repos: GitstubStore,
  fs: GitFs,
): Promise<Response> {
  const persona = await requirePersona(context);
  if (persona instanceof Response) return persona;
  const params = repoParams(context);
  if (params instanceof Response) return params;
  const number = pullNumber(context);
  if (number instanceof Response) return number;
  const state = await context.store.load();
  const pull = findPull(state, params.owner, params.repo, number);
  if (!pull) return errorResponse(404, 'not_found');
  const head = splitHead(pull.head, pull.owner);
  const headSha = await repos.branchSha(head.owner, pull.repo, head.branch);
  const baseTip = await repos.branchSha(pull.owner, pull.repo, pull.base);
  if (!headSha || !baseTip) return jsonResponse({ shas: [] });
  const headGitdir = repos.gitdirFor(head.owner, pull.repo);
  const baseSha =
    (await mergeBase(fs, headGitdir, headSha, baseTip)) ??
    (await mergeBase(fs, repos.gitdirFor(pull.owner, pull.repo), headSha, baseTip));
  if (!baseSha) return jsonResponse({ shas: [] });
  return jsonResponse({ shas: await commitsBetween(fs, headGitdir, headSha, baseSha) });
}

async function readRoundBody(request: Request): Promise<RoundBody | Response> {
  const body = await readBody<Record<string, unknown>>(request);
  if (!body) return invalidRequest('body');
  const text = body.body ?? '';
  if (typeof text !== 'string') return invalidRequest('body');
  const reviewers = body.reviewers ?? [];
  if (!Array.isArray(reviewers) || reviewers.some((entry) => typeof entry !== 'string')) {
    return invalidRequest('reviewers');
  }
  if (reviewers.some((entry) => !REVIEWER_PATTERN.test(entry as string))) {
    return invalidRequest('reviewers');
  }
  return { body: text, reviewers: reviewers as string[] };
}

async function handleRound(context: GitstubRequestContext): Promise<Response> {
  const persona = await requirePersona(context);
  if (persona instanceof Response) return persona;
  const params = repoParams(context);
  if (params instanceof Response) return params;
  const number = pullNumber(context);
  if (number instanceof Response) return number;
  const body = await readRoundBody(context.request);
  if (body instanceof Response) return body;
  const state = await context.store.load();
  const pull = findPull(state, params.owner, params.repo, number);
  if (!pull) return errorResponse(404, 'not_found');
  pull.body = body.body;
  pull.reviewers = body.reviewers;
  await context.store.save(state);
  return new Response(null, { status: 204 });
}

/**
 * Build the proposal and review round routes of the gitstub.
 * @param repos - Repository store the routes act on.
 * @param fs - Filesystem holding the bare repositories, used to walk history.
 * @returns Routes serving the fake proposal and round endpoints.
 */
export function proposalRoutes(repos: GitstubStore, fs: GitFs): GitstubRoute[] {
  return [
    {
      method: 'GET',
      pattern: `${REPOS_PATH}/{owner}/{repo}/proposals`,
      handler: (context) => handleProposals(context, repos, fs),
    },
    {
      method: 'GET',
      pattern: `${REPOS_PATH}/{owner}/{repo}/proposals/{number}/commits`,
      handler: (context) => handleProposalCommits(context, repos, fs),
    },
    {
      method: 'POST',
      pattern: `${REPOS_PATH}/{owner}/{repo}/pulls/{number}/round`,
      handler: handleRound,
    },
  ];
}
