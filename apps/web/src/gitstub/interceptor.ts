/**
 * Fetch interceptor that routes demo traffic to the in-browser gitstub.
 *
 * Installed before any app module loads on an `/@demo/<scenario>` page. Every
 * same-origin `/@api/*` request and every `api.github.com` /
 * `raw.githubusercontent.com` request is answered by gitstub; everything else
 * reaches the original fetch untouched. The real BFF is never contacted from a
 * demo page, so an unmatched `/@api` path answers gitstub's 404 instead of
 * falling through.
 */

import { errorResponse } from './router';

/** Hosts answered by the fake public GitHub API and raw content routes. */
const GITHUB_HOSTS = new Set(['api.github.com', 'raw.githubusercontent.com']);

/** Path prefix of the same-origin BFF API. */
const API_PREFIX = '/@api';

/** Origin used to resolve relative request targets. */
const FALLBACK_ORIGIN = 'http://gitstub.local';

/** Request handler exposed by a gitstub instance. */
export interface GitstubRequestHandler {
  /**
   * Answer one request.
   * @param request - Incoming request with an absolute URL.
   * @returns The response, or null when gitstub does not own the request.
   */
  handle(request: Request): Promise<Response | null>;
}

/** Window subset the interceptor installs itself on. */
export interface FetchInterceptorWindow {
  /** Fetch function installed on the window. */
  fetch: typeof fetch;
  /** Document location used to resolve relative request targets. */
  location?: { href: string };
}

/** Any fetch-compatible function. */
type FetchLike = (input: string | URL | Request, init?: RequestInit) => Promise<Response>;

/**
 * Resolve the request target to an absolute URL.
 * @param input - Request, URL or path passed to fetch.
 * @param origin - Base URL for relative paths.
 * @returns The absolute request URL.
 */
function resolveUrl(input: string | URL | Request, origin: string): URL {
  if (typeof input === 'string') return new URL(input, origin);
  if (input instanceof URL) return new URL(input.href);
  return new URL(input.url);
}

/**
 * Turn the fetch arguments into a `Request` with an absolute URL.
 * @param input - Request, URL or path passed to fetch.
 * @param init - Optional request init.
 * @param url - Resolved absolute request URL.
 * @returns The normalized request.
 */
function toRequest(
  input: string | URL | Request,
  init: RequestInit | undefined,
  url: URL,
): Request {
  if (input instanceof Request && !init) return input;
  return new Request(url.href, init);
}

/**
 * Decide whether a URL belongs to gitstub.
 * @param url - Absolute request URL.
 * @param origin - Origin of the demo page.
 * @returns True for same-origin `/@api` paths and the fake GitHub hosts.
 */
function isGitstubUrl(url: URL, origin: string): boolean {
  if (GITHUB_HOSTS.has(url.host)) return true;
  return (
    url.origin === origin && (url.pathname === API_PREFIX || url.pathname.startsWith(`${API_PREFIX}/`))
  );
}

/**
 * Install the gitstub fetch interceptor on a window.
 *
 * Same-origin `/@api` requests and requests to `api.github.com` /
 * `raw.githubusercontent.com` are answered by gitstub. Unmatched `/@api` paths
 * answer gitstub's 404 and never reach the original fetch. All other requests
 * call the original fetch with the original arguments.
 *
 * @param win - Window whose `fetch` is replaced.
 * @param gitstub - Gitstub instance serving the intercepted requests.
 * @returns Uninstall function that restores the original fetch.
 */
export function installFetchInterceptor(
  win: FetchInterceptorWindow,
  gitstub: GitstubRequestHandler,
): () => void {
  const originalFetch = win.fetch as FetchLike;
  const origin = win.location?.href ?? FALLBACK_ORIGIN;

  const interceptor: FetchLike = async (input, init) => {
    const url = resolveUrl(input, origin);
    if (!isGitstubUrl(url, new URL(origin).origin)) {
      return originalFetch(input, init);
    }

    const response = await gitstub.handle(toRequest(input, init, url));
    return response ?? errorResponse(404, 'not_found');
  };

  win.fetch = interceptor as typeof fetch;

  return () => {
    win.fetch = originalFetch as typeof fetch;
  };
}
