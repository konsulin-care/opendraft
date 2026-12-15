import { describe, it, expect } from 'vitest';
import git from 'isomorphic-git';
import { MemoryFS } from '../src/memory-fs.js';
import { GitstubStore } from '../src/gitstub/store.js';
import { createGitstubHttp } from '../src/gitstub/http-client.js';
import { handleGitRequest } from '../src/gitstub/handler.js';
import { decodePktLines, encodePktLines } from '../src/gitstub/pkt-line.js';
import type { HttpClient } from 'isomorphic-git';
import type { CommitSpec, RepoSpec } from '../src/gitstub/types.js';

const OWNER = 'demo-lab';
const REPO = 'contributor-submit';
const AUTHOR = { name: 'Demo Author', email: 'demo@example.com' };
const URL = `https://api.github.com/${OWNER}/${REPO}.git`;
const decoder = new TextDecoder();

/**
 * Build a repository with one commit on main.
 * @returns Repository specification.
 */
function buildSpec(): RepoSpec {
  const initial: CommitSpec = {
    id: 'c1',
    branch: 'main',
    author: AUTHOR,
    message: 'Initial commit',
    timestamp: 1_700_000_000,
    files: { 'README.md': '# Demo\n' },
  };
  return { defaultBranch: 'main', commits: [initial] };
}

/**
 * Seed the demo repository into a store on its own filesystem.
 * @param spec - Repository specification.
 * @returns Server store, server filesystem and a client filesystem for clones.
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
 * Clone the stub repository into a client filesystem.
 * @param store - Seeded gitstub repository store.
 * @param clientFs - Client filesystem receiving the clone.
 * @param dir - Working directory of the clone.
 * @returns HTTP client used for the clone.
 */
async function cloneStub(
  store: GitstubStore,
  clientFs: MemoryFS,
  dir: string,
): Promise<HttpClient> {
  const http = createGitstubHttp(store, 'https://api.github.com');
  await git.clone({ fs: clientFs, http, dir, url: URL, singleBranch: true });
  return http;
}

/**
 * Create a commit in a cloned working tree.
 * @param clientFs - Client filesystem holding the clone.
 * @param dir - Working directory of the clone.
 * @param message - Commit message.
 * @param files - Files to write before committing.
 * @returns Oid of the new commit.
 */
async function commitInClone(
  clientFs: MemoryFS,
  dir: string,
  message: string,
  files: Record<string, string>,
): Promise<string> {
  for (const [path, contents] of Object.entries(files)) {
    await clientFs.promises.writeFile(`${dir}/${path}`, contents, {
      encoding: 'utf8',
    });
    await git.add({ fs: clientFs, dir, filepath: path });
  }
  return git.commit({
    fs: clientFs,
    dir,
    message,
    author: { ...AUTHOR, timestamp: 1_700_000_500, timezoneOffset: 0 },
  });
}

/**
 * Push a new branch from a fresh clone.
 * @param store - Seeded gitstub repository store.
 * @param clientFs - Client filesystem receiving the clone and commit.
 * @param branch - Branch name to create and push.
 * @returns HTTP client and oid of the pushed commit.
 */
async function pushBranch(
  store: GitstubStore,
  clientFs: MemoryFS,
  branch: string,
): Promise<{ http: HttpClient; oid: string }> {
  const http = await cloneStub(store, clientFs, '/work');
  await git.branch({ fs: clientFs, dir: '/work', ref: branch });
  await git.checkout({ fs: clientFs, dir: '/work', ref: branch });
  const oid = await commitInClone(clientFs, '/work', `${branch} work`, {
    [`manuscript/${branch}.md`]: `${branch}\n`,
  });
  await git.push({
    fs: clientFs,
    http,
    dir: '/work',
    url: URL,
    ref: branch,
    remoteRef: branch,
  });
  return { http, oid };
}

/**
 * Decode a receive-pack response body into its concatenated status text.
 * @param body - Raw response body.
 * @returns Status report text.
 */
function readReport(body: Uint8Array): string {
  return decodePktLines(body)
    .filter((packet) => packet.kind === 'data')
    .map((packet) => (packet.kind === 'data' ? decoder.decode(packet.data) : ''))
    .join('');
}

/**
 * Advance the server main branch through an ordinary push from another clone.
 * @param store - Seeded gitstub repository store.
 * @param serverFs - Server filesystem holding the bare repository.
 * @param serverGitdir - Bare git directory of the repository.
 * @returns The new oid of `refs/heads/main`.
 */
async function advanceMain(
  store: GitstubStore,
  serverFs: MemoryFS,
  serverGitdir: string,
): Promise<string> {
  const otherFs = new MemoryFS();
  const otherHttp = await cloneStub(store, otherFs, '/other');
  await commitInClone(otherFs, '/other', 'Other work', {
    'manuscript/other.md': 'other\n',
  });
  const pushed = await git.push({
    fs: otherFs,
    http: otherHttp,
    dir: '/other',
    url: URL,
    ref: 'main',
    remoteRef: 'main',
  });
  expect(pushed.ok).toBe(true);
  return git.resolveRef({
    fs: serverFs,
    gitdir: serverGitdir,
    ref: 'refs/heads/main',
  });
}

describe('receive-pack branch creation', () => {
  it('creates a pushed branch that a fresh clone can see', async () => {
    const { store, serverFs, clientFs } = await createStub(buildSpec());
    const { oid } = await pushBranch(store, clientFs, 'feature');

    const branches = await git.listBranches({
      fs: serverFs,
      gitdir: store.gitdirFor(OWNER, REPO),
    });
    expect(branches).toContain('feature');

    const freshFs = new MemoryFS();
    const freshHttp = createGitstubHttp(store, 'https://api.github.com');
    await git.clone({
      fs: freshFs,
      http: freshHttp,
      dir: '/fresh',
      url: URL,
      ref: 'feature',
      singleBranch: true,
    });
    expect(await git.resolveRef({ fs: freshFs, dir: '/fresh', ref: 'HEAD' })).toBe(
      oid,
    );
    expect(
      await freshFs.promises.readFile('/fresh/manuscript/feature.md', {
        encoding: 'utf8',
      }),
    ).toBe('feature\n');
  });
});

describe('receive-pack stale push', () => {
  it('reports ng and keeps the ref when the old oid no longer matches', async () => {
    const { store, serverFs } = await createStub(buildSpec());
    const serverGitdir = store.gitdirFor(OWNER, REPO);
    const firstOid = await git.resolveRef({
      fs: serverFs,
      gitdir: serverGitdir,
      ref: 'refs/heads/main',
    });

    const movedOid = await advanceMain(store, serverFs, serverGitdir);
    expect(movedOid).not.toBe(firstOid);

    // A stale push claims the old oid it last observed.
    const body = encodePktLines([
      `${firstOid} ${movedOid} refs/heads/main\n`,
      null,
    ]);
    const response = await handleGitRequest(store, {
      method: 'POST',
      path: `/${OWNER}/${REPO}.git/git-receive-pack`,
      body,
    });

    expect(response.status).toBe(200);
    expect(readReport(response.body)).toContain('ng refs/heads/main fetch first\n');
    expect(
      await git.resolveRef({
        fs: serverFs,
        gitdir: serverGitdir,
        ref: 'refs/heads/main',
      }),
    ).toBe(movedOid);
  });
});

describe('receive-pack branch deletion', () => {
  it('deletes a branch with a delete push', async () => {
    const { store, serverFs, clientFs } = await createStub(buildSpec());
    const { http } = await pushBranch(store, clientFs, 'scratch');
    const serverGitdir = store.gitdirFor(OWNER, REPO);

    expect(
      await git.listBranches({ fs: serverFs, gitdir: serverGitdir }),
    ).toContain('scratch');

    await git.push({
      fs: clientFs,
      http,
      dir: '/work',
      url: URL,
      ref: 'scratch',
      remoteRef: 'scratch',
      delete: true,
    });

    expect(
      await git.listBranches({ fs: serverFs, gitdir: serverGitdir }),
    ).not.toContain('scratch');
  });
});
