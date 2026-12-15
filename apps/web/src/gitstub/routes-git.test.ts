/**
 * Git relay route tests.
 *
 * `RemoteGit` from `@opendraft/git` drives the routes through the real
 * isomorphic-git web HTTP client, whose global `fetch` is the gitstub fetch.
 * This is the drift guard for the git smart-HTTP relay.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { webcrypto } from 'node:crypto';
import git from '../../../../packages/git/node_modules/isomorphic-git/index.js';
import type { HttpClient } from '../../../../packages/git/node_modules/isomorphic-git/index.js';
import { GitstubStore, MemoryFS, RemoteGit, relayUrl } from '@opendraft/git';
import type { RepoSpec } from '@opendraft/git';
import { createGitstubFetch } from './router';
import { gitRoutes } from './routes-git';
import type { GitstubFs } from './state';
import { createDefaultState, GitstubStateStore } from './state';

/** Author identity used by the seeded fixtures. */
const AUTHOR = { name: 'Demo Author', email: 'demo@example.com' };

/** Origin the relay URLs are built for. */
const ORIGIN = 'http://gitstub.local';

/** Fixture spec: one commit on `main`. */
const SPEC: RepoSpec = {
  defaultBranch: 'main',
  commits: [
    {
      id: 'c1',
      branch: 'main',
      message: 'Initial commit',
      author: AUTHOR,
      timestamp: 1_700_000_000,
      files: { 'README.md': '# Demo\n' },
    },
  ],
};

/** Gitstub fixture with a seeded repository and the relay routes. */
interface Fixture {
  /** Fetch function serving the gitstub routes. */
  fetchFn: typeof fetch;
  /** Repository store behind the routes. */
  repos: GitstubStore;
  /** Repository filesystem shared by state and repositories. */
  fs: MemoryFS;
}

/**
 * Load the isomorphic-git web HTTP client.
 * @returns The HTTP client backed by the global fetch.
 */
async function loadHttp(): Promise<HttpClient> {
  const module = await import(
    '../../../../packages/git/node_modules/isomorphic-git/http/web/index.js'
  );
  return module.default as HttpClient;
}

/**
 * Seed the scenario repository and build a fetch over the git relay routes.
 * @returns The fetch function and repository store.
 */
async function setup(): Promise<Fixture> {
  vi.stubGlobal('crypto', webcrypto);
  const fs = new MemoryFS();
  const repos = new GitstubStore(fs, '/repos');
  await repos.create('demo-lab', 'paper', SPEC);

  const stateFs: GitstubFs = {
    readFile: (path) => fs.promises.readFile(path, { encoding: 'utf8' }) as Promise<string>,
    writeFile: (path, data) => fs.promises.writeFile(path, data),
  };
  const stateStore = new GitstubStateStore(stateFs);
  await stateStore.save({ ...createDefaultState(), activePersona: 'demo-contributor' });

  const fetchFn = createGitstubFetch(gitRoutes(repos), stateStore) as unknown as typeof fetch;
  return { fetchFn, repos, fs };
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('gitstub git relay', () => {
  it('round-trips a new commit through clone, commit, push and re-clone', async () => {
    const { fetchFn } = await setup();
    vi.stubGlobal('fetch', fetchFn);
    const http = await loadHttp();
    const url = relayUrl(ORIGIN, 'demo-lab', 'paper');

    const writer = new RemoteGit({ http, fs: new MemoryFS(), dir: '/clone' });
    const cloned = await writer.clone(url);
    expect(cloned.branch).toBe('main');

    await writer.fs.promises.writeFile('/clone/manuscript/chapter1.md', 'one');
    await git.add({ fs: writer.fs, dir: '/clone', filepath: 'manuscript/chapter1.md' });
    await git.commit({
      fs: writer.fs,
      dir: '/clone',
      message: 'Add chapter one',
      author: { ...AUTHOR, timestamp: 1_700_000_100, timezoneOffset: 0 },
    });
    await writer.push(url, 'main');

    const reader = new RemoteGit({ http, fs: new MemoryFS(), dir: '/reclone' });
    const recloned = await reader.clone(url);
    const content = await reader.fs.promises.readFile('/reclone/manuscript/chapter1.md', {
      encoding: 'utf8',
    });

    expect(recloned.branch).toBe('main');
    expect(recloned.sha).not.toBe(cloned.sha);
    expect(content).toBe('one');
  });

  it('answers 404 for a repository that does not exist', async () => {
    const { fetchFn } = await setup();
    vi.stubGlobal('fetch', fetchFn);
    const url = relayUrl(ORIGIN, 'demo-lab', 'missing');

    const response = await fetch(`${url}/info/refs?service=git-upload-pack`);

    expect(response.status).toBe(404);
  });
});
