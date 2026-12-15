/**
 * Tiny request router for the in-browser gitstub.
 *
 * Routes are declared as `METHOD /pattern/{param}/{rest...}` strings and
 * answered with a fetch `Response`. JSON errors use the same
 * `{"error": code}` shape as the Go BFF `writeError`, and unmatched `/@api/*`
 * paths answer 404 `{"error":"not_found"}`.
 */

import type { GitstubStateStore } from './state';

/** Base URL used to turn relative request paths into a `Request`. */
const BASE_URL = 'http://gitstub.local';

/** Context handed to a gitstub route handler. */
export interface GitstubRequestContext {
  /** Incoming request. */
  request: Request;
  /** Parsed request URL. */
  url: URL;
  /** Path parameters captured by the pattern. */
  params: Record<string, string>;
  /** Persistent gitstub state store. */
  store: GitstubStateStore;
}

/** Handler for one matched route. */
export type GitstubHandler = (context: GitstubRequestContext) => Response | Promise<Response>;

/** A declared gitstub route. */
export interface GitstubRoute {
  /** HTTP method the route answers, e.g. `GET`. */
  method: string;
  /** Path pattern, e.g. `/@api/repos/{owner}/{repo}/permissions`. */
  pattern: string;
  /** Handler invoked for a match. */
  handler: GitstubHandler;
}

/** Result of matching a request against the route table. */
export interface GitstubMatch {
  /** Matched route. */
  route: GitstubRoute;
  /** Captured path parameters. */
  params: Record<string, string>;
}

/** Fetch-compatible function served by a router. */
export type GitstubFetch = (input: string | URL | Request, init?: RequestInit) => Promise<Response>;

/** One compiled path segment. */
interface CompiledSegment {
  /** Matcher for regular segments. */
  pattern: RegExp;
  /** Parameter names in capture order. */
  names: string[];
  /** Parameter name when this segment consumes the remaining path. */
  restName?: string;
}

/** A compiled route pattern. */
interface CompiledPattern {
  /** Compiled segments. */
  segments: CompiledSegment[];
}

/** Escape a literal path fragment for use inside a regular expression. */
function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * Compile one pattern segment, supporting `{param}` in any position and a
 * trailing `{name...}` rest capture.
 * @param segment - Pattern segment.
 * @returns The compiled segment.
 */
function compileSegment(segment: string): CompiledSegment {
  const rest = /^\{(\w+)\.\.\.\}$/.exec(segment);
  if (rest) return { pattern: /^.*$/, names: [], restName: rest[1] };

  const names: string[] = [];
  let source = '^';
  let index = 0;
  const token = /\{(\w+)\}/g;
  let match = token.exec(segment);
  while (match) {
    source += escapeRegExp(segment.slice(index, match.index));
    source += '([^/]+?)';
    names.push(match[1]);
    index = match.index + match[0].length;
    match = token.exec(segment);
  }
  source += `${escapeRegExp(segment.slice(index))}$`;
  return { pattern: new RegExp(source), names };
}

/**
 * Compile a route pattern into matchers.
 * @param pattern - Route pattern starting with `/`.
 * @returns Compiled segments.
 */
export function compilePattern(pattern: string): CompiledPattern {
  const trimmed = pattern.replace(/^\/+/, '').replace(/\/+$/, '');
  const segments = trimmed === '' ? [] : trimmed.split('/');
  return { segments: segments.map(compileSegment) };
}

/**
 * Match a request path against one compiled pattern.
 * @param pattern - Compiled pattern.
 * @param pathname - Request pathname without the query string.
 * @returns Captured parameters, or null when the path does not match.
 */
export function matchPattern(pattern: CompiledPattern, pathname: string): Record<string, string> | null {
  const trimmed = pathname.replace(/^\/+/, '').replace(/\/+$/, '');
  const segments = trimmed === '' ? [] : trimmed.split('/');
  const params: Record<string, string> = {};

  for (let index = 0; index < pattern.segments.length; index += 1) {
    const compiled = pattern.segments[index];
    if (compiled.restName) {
      params[compiled.restName] = decodeURIComponent(segments.slice(index).join('/'));
      return params;
    }
    const segment = segments[index];
    if (segment === undefined) return null;
    const matched = compiled.pattern.exec(segment);
    if (!matched) return null;
    compiled.names.forEach((name, capture) => {
      params[name] = decodeURIComponent(matched[capture + 1]);
    });
  }

  return segments.length === pattern.segments.length ? params : null;
}

/**
 * Build a JSON response with the given status and body.
 * @param body - Value encoded as JSON.
 * @param status - HTTP status code (default: 200).
 * @returns The JSON response.
 */
export function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

/**
 * Build the `{"error": code}` response used by the Go BFF `writeError`.
 * @param status - HTTP status code.
 * @param code - Stable error code.
 * @returns The error response.
 */
export function errorResponse(status: number, code: string): Response {
  return jsonResponse({ error: code }, status);
}

/**
 * Match a method and pathname against the route table.
 * @param routes - Declared routes.
 * @param method - Request method, case-insensitive.
 * @param pathname - Request pathname without the query string.
 * @returns The matching route and parameters, or null.
 */
export function matchRoute(
  routes: readonly GitstubRoute[],
  method: string,
  pathname: string,
): GitstubMatch | null {
  const wanted = method.toUpperCase();
  for (const route of routes) {
    if (route.method.toUpperCase() !== wanted) continue;
    const params = matchPattern(compilePattern(route.pattern), pathname);
    if (params) return { route, params };
  }
  return null;
}

/**
 * Turn a relative or absolute request target into a `Request`.
 * @param input - Request, URL or path.
 * @param init - Optional request init.
 * @returns The normalized request.
 */
function toRequest(input: string | URL | Request, init?: RequestInit): Request {
  if (input instanceof Request) return init ? new Request(input, init) : input;
  const target = input instanceof URL ? input : new URL(input, BASE_URL);
  return new Request(target, init);
}

/**
 * Build a fetch function that answers gitstub routes.
 *
 * Unmatched `/@api/*` paths answer 404 `{"error":"not_found"}`. Other paths go
 * to the optional fallback handler and otherwise answer the same 404.
 *
 * @param routes - Routes handled by the router.
 * @param store - Persistent gitstub state store.
 * @param fallback - Optional handler for paths no route matched.
 * @returns A fetch-compatible function for the demo fetch interceptor.
 */
export function createGitstubFetch(
  routes: readonly GitstubRoute[],
  store: GitstubStateStore,
  fallback?: GitstubHandler,
): GitstubFetch {
  return async (input, init) => {
    const request = toRequest(input, init);
    const url = new URL(request.url);
    const match = matchRoute(routes, request.method, url.pathname);
    if (match) {
      return match.route.handler({ request, url, params: match.params, store });
    }
    if (fallback) return fallback({ request, url, params: {}, store });
    return errorResponse(404, 'not_found');
  };
}
