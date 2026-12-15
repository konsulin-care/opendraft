import type { HttpClient, GitHttpRequest, GitHttpResponse } from 'isomorphic-git';
import { handleGitRequest } from './handler.js';
import type { GitstubStore } from './store.js';

/** Standard status text for the codes the gitstub handler returns. */
const STATUS_TEXT: Record<number, string> = {
  200: 'OK',
  400: 'Bad Request',
  404: 'Not Found',
  405: 'Method Not Allowed',
};

/**
 * Extract the pathname from an absolute or relative URL.
 * @param url - Absolute URL or root-relative path.
 * @returns Pathname beginning with a slash.
 */
function pathnameOf(url: string): string {
  try {
    return new URL(url).pathname;
  } catch {
    const [path] = url.split(/[?#]/, 1);
    return path.startsWith('/') ? path : `/${path}`;
  }
}

/**
 * Extract the raw query string from an absolute or relative URL.
 * @param url - Absolute URL or root-relative path.
 * @returns Query without the leading question mark, or an empty string.
 */
function queryOf(url: string): string {
  try {
    return new URL(url).search.replace(/^\?/, '');
  } catch {
    const queryIndex = url.indexOf('?');
    if (queryIndex === -1) {
      return '';
    }
    return url.slice(queryIndex + 1).split('#', 1)[0];
  }
}

/**
 * Remove the relay prefix from a request pathname.
 * @param pathname - Full request pathname.
 * @param prefix - Relay prefix such as `/@api/git`.
 * @returns Repository relative path beginning with a slash.
 */
function stripPrefix(pathname: string, prefix: string): string {
  if (!prefix) {
    return pathname;
  }
  const prefixPath = pathnameOf(prefix).replace(/\/+$/, '');
  if (!prefixPath || prefixPath === '/') {
    return pathname;
  }
  if (pathname === prefixPath) {
    return '/';
  }
  if (pathname.startsWith(`${prefixPath}/`)) {
    return pathname.slice(prefixPath.length);
  }
  return pathname;
}

/**
 * Collect a request body from any iterable shape isomorphic-git may pass.
 * @param body - Async iterable, iterable, byte array or undefined.
 * @returns Combined request body bytes.
 */
async function collectBody(body: unknown): Promise<Uint8Array> {
  if (!body) {
    return new Uint8Array();
  }
  if (body instanceof Uint8Array) {
    return body;
  }

  const chunks: Uint8Array[] = [];
  if (typeof (body as AsyncIterable<Uint8Array>)[Symbol.asyncIterator] === 'function') {
    for await (const chunk of body as AsyncIterable<Uint8Array>) {
      chunks.push(chunk);
    }
  } else if (typeof (body as Iterable<Uint8Array>)[Symbol.iterator] === 'function') {
    for (const chunk of body as Iterable<Uint8Array>) {
      chunks.push(chunk);
    }
  }

  const total = chunks.reduce((sum, chunk) => sum + chunk.length, 0);
  const combined = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    combined.set(chunk, offset);
    offset += chunk.length;
  }
  return combined;
}

/**
 * Yield one response body buffer as an async iterator.
 * @param body - Response body bytes.
 * @returns Async iterator over a single chunk.
 */
async function* singleChunk(body: Uint8Array): AsyncIterableIterator<Uint8Array> {
  yield body;
}

/**
 * Create an isomorphic-git HTTP client backed by a gitstub repository store.
 *
 * Requests whose URL starts with `prefix` are routed into the transport-neutral
 * git handler; the prefix is stripped before matching repository paths.
 * @param store - Seeded gitstub repository store.
 * @param prefix - Relay URL prefix such as `https://api.github.com`.
 * @returns Isomorphic-git HTTP client.
 */
export function createGitstubHttp(
  store: GitstubStore,
  prefix = '',
): HttpClient {
  return {
    request: async (request: GitHttpRequest): Promise<GitHttpResponse> => {
      const response = await handleGitRequest(store, {
        method: request.method ?? 'GET',
        path: stripPrefix(pathnameOf(request.url), prefix),
        query: queryOf(request.url),
        body: await collectBody(request.body),
      });

      return {
        url: request.url,
        method: (request.method ?? 'GET').toUpperCase(),
        statusCode: response.status,
        statusMessage: STATUS_TEXT[response.status] ?? 'Error',
        headers: response.headers,
        body: singleChunk(response.body),
      };
    },
  };
}
