import type { FsClient } from 'isomorphic-git';
import { buildInfoRefsAdvertisement } from './info-refs.js';
import type { GitService } from './info-refs.js';
import type { GitstubStore } from './store.js';
import { handleUploadPack } from './upload-pack.js';
import { handleReceivePack } from './receive-pack.js';

/** Transport-neutral git smart HTTP request. */
export interface GitRequest {
  /** HTTP method, upper or lower case. */
  method: string;
  /** Request path relative to the git relay root, including the `.git` part. */
  path: string;
  /** Raw query string without the leading question mark. */
  query?: string;
  /** Raw request body, empty for GET requests. */
  body?: Uint8Array;
}

/** Transport-neutral git smart HTTP response. */
export interface GitResponse {
  /** HTTP status code. */
  status: number;
  /** Response headers with lower-case names. */
  headers: Record<string, string>;
  /** Raw response body. */
  body: Uint8Array;
}

/** Store shape that exposes the backing filesystem to the handler. */
interface StoreWithFs {
  /** Repository filesystem, private on the class but available at runtime. */
  fs: FsClient;
}

const encoder = new TextEncoder();

/** A route matched from a repository request path. */
interface RepoRoute {
  /** Repository owner. */
  owner: string;
  /** Repository name without the `.git` suffix. */
  repo: string;
  /** Endpoint below the repository path. */
  endpoint: 'info/refs' | 'git-upload-pack' | 'git-receive-pack';
}

/**
 * Build a plain text response.
 * @param status - HTTP status code.
 * @param message - Response text.
 * @returns Transport-neutral response.
 */
function textResponse(status: number, message: string): GitResponse {
  return {
    status,
    headers: { 'content-type': 'text/plain; charset=utf-8' },
    body: encoder.encode(message),
  };
}

/**
 * Match a repository path against the smart HTTP routes.
 * @param path - Request path possibly including a leading slash.
 * @returns Matched route or null when the path is not a git endpoint.
 */
function matchRoute(path: string): RepoRoute | null {
  const match = /^\/([^/]+)\/([^/]+)\.git\/(info\/refs|git-upload-pack|git-receive-pack)\/?$/.exec(
    path,
  );
  if (!match) {
    return null;
  }

  return {
    owner: decodeURIComponent(match[1]),
    repo: decodeURIComponent(match[2]),
    endpoint: match[3] as RepoRoute['endpoint'],
  };
}

/**
 * Read a query parameter from a raw query string.
 * @param query - Raw query string without the leading question mark.
 * @param name - Parameter name.
 * @returns Parameter value or undefined.
 */
function queryParam(query: string | undefined, name: string): string | undefined {
  if (!query) {
    return undefined;
  }
  return new URLSearchParams(query).get(name) ?? undefined;
}

/** Resolved repository context passed to the endpoint handlers. */
interface RouteContext {
  /** Repository filesystem holding the bare repository. */
  fs: FsClient;
  /** Bare git directory of the repository. */
  gitdir: string;
  /** Upper-case HTTP method of the request. */
  method: string;
}

/**
 * Answer an `info/refs` service advertisement request.
 * @param context - Resolved repository context.
 * @param query - Raw query string of the request.
 * @returns Transport-neutral response.
 */
async function handleInfoRefs(
  context: RouteContext,
  query: string | undefined,
): Promise<GitResponse> {
  if (context.method !== 'GET') {
    return textResponse(405, 'Method Not Allowed\n');
  }

  const service = queryParam(query, 'service') ?? 'git-upload-pack';
  if (service !== 'git-upload-pack' && service !== 'git-receive-pack') {
    return textResponse(400, 'Unsupported service\n');
  }

  const advertisement = await buildInfoRefsAdvertisement({
    fs: context.fs,
    gitdir: context.gitdir,
    service: service as GitService,
  });
  return {
    status: 200,
    headers: { 'content-type': advertisement.contentType },
    body: advertisement.body,
  };
}

/**
 * Answer a stateless-rpc `git-upload-pack` request.
 * @param context - Resolved repository context.
 * @param body - Raw request body.
 * @returns Transport-neutral response.
 */
async function handleUploadPackRequest(
  context: RouteContext,
  body: Uint8Array | undefined,
): Promise<GitResponse> {
  if (context.method !== 'POST') {
    return textResponse(405, 'Method Not Allowed\n');
  }

  const result = await handleUploadPack({
    fs: context.fs,
    gitdir: context.gitdir,
    body: body ?? new Uint8Array(),
  });
  return {
    status: 200,
    headers: { 'content-type': result.contentType },
    body: result.body,
  };
}

/**
 * Answer a stateless-rpc `git-receive-pack` request.
 * @param context - Resolved repository context.
 * @param body - Raw request body.
 * @returns Transport-neutral response.
 */
async function handleReceivePackRequest(
  context: RouteContext,
  body: Uint8Array | undefined,
): Promise<GitResponse> {
  if (context.method !== 'POST') {
    return textResponse(405, 'Method Not Allowed\n');
  }

  const result = await handleReceivePack({
    fs: context.fs,
    gitdir: context.gitdir,
    body: body ?? new Uint8Array(),
  });
  return {
    status: 200,
    headers: { 'content-type': result.contentType },
    body: result.body,
  };
}

/**
 * Handle a stateless git smart HTTP request against a gitstub repository store.
 *
 * Routes `/<owner>/<repo>.git/info/refs` for ref discovery,
 * `/<owner>/<repo>.git/git-upload-pack` for fetch negotiation and
 * `/<owner>/<repo>.git/git-receive-pack` for pushes. Unknown repositories and
 * unknown routes answer 404.
 * @param store - Seeded gitstub repository store.
 * @param request - Transport-neutral request.
 * @returns Transport-neutral response.
 */
export async function handleGitRequest(
  store: GitstubStore,
  request: GitRequest,
): Promise<GitResponse> {
  const route = matchRoute(request.path);
  if (!route) {
    return textResponse(404, 'Not Found\n');
  }

  if (!(await store.has(route.owner, route.repo))) {
    return textResponse(404, 'Repository not found\n');
  }

  const context: RouteContext = {
    fs: (store as unknown as StoreWithFs).fs,
    gitdir: store.gitdirFor(route.owner, route.repo),
    method: request.method.toUpperCase(),
  };

  if (route.endpoint === 'info/refs') {
    return handleInfoRefs(context, request.query);
  }
  if (route.endpoint === 'git-upload-pack') {
    return handleUploadPackRequest(context, request.body);
  }
  if (route.endpoint === 'git-receive-pack') {
    return handleReceivePackRequest(context, request.body);
  }
  return textResponse(404, 'Not Found\n');
}
