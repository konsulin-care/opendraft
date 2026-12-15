/**
 * Assemble the in-browser gitstub from its route modules.
 *
 * A gitstub instance owns a bare-repository store, a persisted state document
 * and every fake BFF / public-GitHub route. The returned `handle` function is
 * transport-neutral: the demo fetch interceptor hands it a request and gets a
 * response, or null when the request is not gitstub's concern.
 */

// isomorphic-git and lightning-fs read and write through a global `Buffer`,
// which browsers do not provide; the polyfill must run before git loads.
import '../github/buffer-polyfill';
import { GitstubStore, findMergeBaseDeepening } from '@opendraft/git';
import type { GitstubRoute } from './router';
import { createGitstubFetch } from './router';
import { authRoutes } from './routes-auth';
import { gitRoutes } from './routes-git';
import { mergeRoutes } from './routes-merge';
import { proposalRoutes } from './routes-proposals';
import { publicRoutes } from './routes-public';
import { pullRoutes } from './routes-pulls';
import { refRoutes } from './routes-refs';
import type { GitstubFs } from './state';
import { GitstubStateStore } from './state';

/** Filesystem accepted by the gitstub repository store. */
export type GitstubRepoFs = ConstructorParameters<typeof GitstubStore>[0];

/** Filesystem accepted by the proposal history routes. */
type HistoryFs = Parameters<typeof findMergeBaseDeepening>[0];

/** Hosts answered by the fake public GitHub API and raw content routes. */
const GITHUB_HOSTS = new Set(['api.github.com', 'raw.githubusercontent.com']);

/** Path prefix of the same-origin BFF API. */
const API_PREFIX = '/@api';

/** Promise-based filesystem subset used to persist the state document. */
interface PromiseFs {
  /** Read a file, optionally as UTF-8 text. */
  readFile(path: string, opts?: unknown): Promise<Uint8Array | string>;
  /** Write UTF-8 text or bytes to a file. */
  writeFile(path: string, data: Uint8Array | string, opts?: unknown): Promise<void>;
}

/** Callback-based filesystem subset accepted by isomorphic-git. */
interface CallbackFs {
  /** Read a file with a callback. */
  readFile(
    path: string,
    opts: { encoding: 'utf8' },
    callback: (error: unknown, data: Uint8Array | string) => void,
  ): void;
  /** Write a file with a callback. */
  writeFile(
    path: string,
    data: string,
    opts: { encoding: 'utf8' },
    callback: (error: unknown) => void,
  ): void;
}

/** Options accepted by {@link createGitstub}. */
export interface CreateGitstubOptions {
  /**
   * Gitstub filesystem, normally `new LightningFS('gitstub')`.
   *
   * Backs both the bare repositories and the persisted state document. The
   * demo storage namespace patch prefixes the underlying IndexedDB name, so the
   * same call yields an isolated upstream per scenario.
   */
  fs: GitstubRepoFs;
}

/** A ready-to-use in-browser gitstub. */
export interface Gitstub {
  /** Bare repository store holding the scenario repositories. */
  repos: GitstubStore;
  /** Persisted personas, pulls and scenario flags. */
  state: GitstubStateStore;
  /** Same-origin BFF routes. */
  routes: GitstubRoute[];
  /**
   * Answer one request.
   * @param request - Incoming request with an absolute URL.
   * @returns The response, or null when the request is not gitstub's concern.
   */
  handle(request: Request): Promise<Response | null>;
}

/**
 * Decode filesystem data as UTF-8 text.
 * @param data - File contents as text or bytes.
 * @returns The decoded text.
 */
function decodeText(data: Uint8Array | string): string {
  return typeof data === 'string' ? data : new TextDecoder().decode(data);
}

/**
 * Adapt either isomorphic-git filesystem flavour to the state store contract.
 * @param fs - Gitstub filesystem.
 * @returns A UTF-8 text filesystem for the state document.
 */
function createStateFs(fs: GitstubRepoFs): GitstubFs {
  const promises = (fs as { promises?: PromiseFs }).promises;
  if (promises) {
    return {
      readFile: async (path) => decodeText(await promises.readFile(path, { encoding: 'utf8' })),
      writeFile: (path, data) => promises.writeFile(path, data, { encoding: 'utf8' }),
    };
  }

  const callbackFs = fs as unknown as CallbackFs;
  return {
    readFile: (path) =>
      new Promise<string>((resolve, reject) => {
        callbackFs.readFile(path, { encoding: 'utf8' }, (error, data) =>
          error ? reject(error) : resolve(decodeText(data)),
        );
      }),
    writeFile: (path, data) =>
      new Promise<void>((resolve, reject) => {
        callbackFs.writeFile(path, data, { encoding: 'utf8' }, (error) =>
          error ? reject(error) : resolve(),
        );
      }),
  };
}

/**
 * Decide whether a request belongs to the fake public GitHub API.
 * @param url - Request URL.
 * @returns True for the GitHub hosts gitstub impersonates.
 */
function isGitHubHost(url: URL): boolean {
  return GITHUB_HOSTS.has(url.host);
}

/**
 * Create the in-browser gitstub.
 *
 * Assembles the bare repository store, the persisted state store and all route
 * modules. The returned `handle` answers:
 *
 * - `api.github.com` and `raw.githubusercontent.com` requests through the
 *   public GitHub routes;
 * - same-origin `/@api/*` requests through the BFF routes (including the git
 *   relay); unmatched `/@api` paths answer 404 `{"error":"not_found"}`;
 * - everything else with null so the caller can pass it through.
 *
 * @param options - Gitstub filesystem.
 * @returns A gitstub instance ready for {@link installFetchInterceptor}.
 */
export function createGitstub(options: CreateGitstubOptions): Gitstub {
  const fs = options.fs;
  const repos = new GitstubStore(fs, '/repos');
  const state = new GitstubStateStore(createStateFs(fs));

  const routes: GitstubRoute[] = [
    ...authRoutes(),
    ...pullRoutes(repos),
    ...refRoutes(repos),
    ...proposalRoutes(repos, fs as unknown as HistoryFs),
    ...mergeRoutes(repos),
    ...gitRoutes(repos),
  ];
  const bffFetch = createGitstubFetch(routes, state);
  const githubFetch = createGitstubFetch(publicRoutes(repos, state), state);

  const handle = async (request: Request): Promise<Response | null> => {
    const url = new URL(request.url);
    if (isGitHubHost(url)) return githubFetch(request);
    if (url.pathname === API_PREFIX || url.pathname.startsWith(`${API_PREFIX}/`)) {
      return bffFetch(request);
    }
    return null;
  };

  return { repos, state, routes, handle };
}
