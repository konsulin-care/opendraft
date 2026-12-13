import { describe, it, expect } from 'vitest';
import git from 'isomorphic-git';
import { MemoryFS } from '../src/memory-fs.js';
import { seedRepo } from '../src/gitstub/seed.js';
import { GitstubStore } from '../src/gitstub/store.js';
import { createGitstubHttp } from '../src/gitstub/http-client.js';
import { handleGitRequest } from '../src/gitstub/handler.js';
import type { HttpClient } from 'isomorphic-git';
import type { CommitSpec, RepoSpec } from '../src/gitstub/types.js';

const OWNER = 'demo-lab';
const REPO = 'reader-public';
const AUTHOR = { name: 'Demo Author', email: 'demo@example.com' };
const URL = `https://api.github.com/${OWNER}/${REPO}.git`;

/**
 * Build a commit specification with one changed file.
 * @param id - Logical commit id.
 * @param message - Commit message.
 * @param timestamp - Commit timestamp in seconds.
 * @param files - Files to write.
 * @returns Commit specification.
 */
function commit(
  id: string,
  message: string,
  timestamp: number,
  files: Record<string, string>,
): CommitSpec {
  return { id, branch: 'main', message, author: AUTHOR, timestamp, files };
}

/**
 * Build a repository with two commits on main.
 * @returns Repository specification.
 */
function buildSpec(): RepoSpec {
  return {
    defaultBranch: 'main',
    commits: [
      commit('c1', 'Initial commit', 1_700_000_000, {
        'README.md': '# Demo\n',
        'manuscript/chapter1.md': 'one',
      }),
      commit('c2', 'Add chapter 2', 1_700_000_100, {
        'manuscript/chapter2.md': 'two',
      }),
    ],
  };
}

/**
 * Seed the demo repository into a store on its own filesystem.
 * @param spec - Repository specification.
 * @returns Server filesystem store and client filesystem.
 */
async function createStub(
  spec: RepoSpec,
): Promise<{ store: GitstubStore; serverFs: MemoryFS; clientFs: MemoryFS }> {
  const serverFs = new MemoryFS();
  const store = new GitstubStore(serverFs, '/repos');
  await store.create(OWNER, REPO, spec);
  return { store, serverFs, clientFs: new MemoryFS() };
}

/**
 * Clone the seeded repository through the gitstub HTTP client.
 * @param store - Seeded gitstub repository store.
 * @param clientFs - Client filesystem receiving the clone.
 * @param depth - Optional shallow clone depth.
 * @returns HTTP client used for the clone, reusable for fetches.
 */
async function cloneStub(
  store: GitstubStore,
  clientFs: MemoryFS,
  depth?: number,
): Promise<HttpClient> {
  const http = createGitstubHttp(store, 'https://api.github.com');
  await git.clone({
    fs: clientFs,
    http,
    dir: '/clone',
    url: URL,
    singleBranch: true,
    ...(depth === undefined ? {} : { depth }),
  });
  return http;
}

/**
 * Read the commit messages reachable from a ref.
 * @param clientFs - Client filesystem holding the clone.
 * @param ref - Ref to walk.
 * @returns Commit messages in log order.
 */
async function logMessages(clientFs: MemoryFS, ref: string): Promise<string[]> {
  const log = await git.log({ fs: clientFs, dir: '/clone', ref });
  return log.map((entry) => entry.commit.message.trim());
}

describe('gitstub upload-pack clone', () => {
  it('checks out the seeded default branch', async () => {
    const { store, clientFs } = await createStub(buildSpec());
    await cloneStub(store, clientFs);

    const files = await git.listFiles({ fs: clientFs, dir: '/clone' });
    expect(files.sort()).toEqual([
      'README.md',
      'manuscript/chapter1.md',
      'manuscript/chapter2.md',
    ]);
    expect(
      await clientFs.promises.readFile('/clone/README.md', { encoding: 'utf8' }),
    ).toBe('# Demo\n');
  });
});

describe('gitstub upload-pack fetch', () => {
  it('fetches a commit added after a depth-1 clone', async () => {
    const spec = buildSpec();
    const { store, serverFs, clientFs } = await createStub(spec);
    const http = await cloneStub(store, clientFs, 1);

    expect(await logMessages(clientFs, 'HEAD')).toEqual(['Add chapter 2']);

    await seedRepo(serverFs, store.gitdirFor(OWNER, REPO), {
      ...spec,
      commits: [
        ...spec.commits,
        commit('c3', 'Third commit', 1_700_000_200, {
          'manuscript/chapter3.md': 'three',
        }),
      ],
    });

    await git.fetch({
      fs: clientFs,
      http,
      dir: '/clone',
      url: URL,
      singleBranch: true,
    });

    expect(await logMessages(clientFs, 'origin/main')).toEqual([
      'Third commit',
      'Add chapter 2',
    ]);
  });
});

describe('gitstub handler routing', () => {
  it('answers 404 for an unknown repository', async () => {
    const { store } = await createStub(buildSpec());

    const response = await handleGitRequest(store, {
      method: 'GET',
      path: '/demo-lab/missing.git/info/refs',
      query: 'service=git-upload-pack',
    });

    expect(response.status).toBe(404);
  });
});
