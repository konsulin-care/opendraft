/**
 * Gitstub git smart-HTTP relay routes.
 *
 * Maps the BFF relay URL built by `relayUrl` in `packages/git/src/remote.ts`
 * (`/@api/git/{owner}/{repo}.git/...`) onto the transport-neutral
 * `handleGitRequest` handler and back into a fetch `Response`.
 */

import { handleGitRequest } from '@opendraft/git';
import type { GitstubStore } from '@opendraft/git';
import type { GitstubRequestContext, GitstubRoute } from './router';

/** Path prefix of the git relay, mirroring the BFF relay route. */
const RELAY_PATH = '/@api/git';

/**
 * Read the request body as raw bytes.
 * @param request - Incoming fetch request.
 * @returns Body bytes, empty for bodyless requests.
 */
async function readBody(request: Request): Promise<Uint8Array> {
  if (!request.body) return new Uint8Array();
  const buffer = await request.arrayBuffer();
  return new Uint8Array(buffer);
}

/**
 * Copy response bytes into an `ArrayBuffer` accepted as a fetch body.
 * @param bytes - Raw response body bytes.
 * @returns Buffer holding the same bytes.
 */
function toBodyInit(bytes: Uint8Array): ArrayBuffer {
  const buffer = new ArrayBuffer(bytes.byteLength);
  new Uint8Array(buffer).set(bytes);
  return buffer;
}

/**
 * Answer one git relay request through the gitstub handler.
 * @param context - Matched route context.
 * @param repos - Repository store the repository lives in.
 * @returns Fetch response carrying the handler status, headers and body.
 */
async function handleRelay(
  context: GitstubRequestContext,
  repos: GitstubStore,
): Promise<Response> {
  const { owner, repo, rest } = context.params;

  const response = await handleGitRequest(repos, {
    method: context.request.method,
    path: `/${owner}/${repo}.git/${rest}`,
    query: context.url.search.replace(/^\?/, ''),
    body: await readBody(context.request),
  });

  return new Response(toBodyInit(response.body), {
    status: response.status,
    headers: response.headers,
  });
}

/**
 * Build the git relay routes of the gitstub.
 * @param repos - Repository store the routes act on.
 * @returns Routes serving the fake git smart-HTTP relay.
 */
export function gitRoutes(repos: GitstubStore): GitstubRoute[] {
  const pattern = `${RELAY_PATH}/{owner}/{repo}.git/{rest...}`;
  return [
    { method: 'GET', pattern, handler: (context) => handleRelay(context, repos) },
    { method: 'POST', pattern, handler: (context) => handleRelay(context, repos) },
  ];
}
