/**
 * Auth, owner and permission route tests.
 *
 * The real BFF client functions from `apps/web/src/github/bff-client.ts` drive
 * the gitstub fetch function, so these tests also guard against drift from the
 * Go handler JSON shapes.
 */
import { beforeEach, describe, expect, it } from 'vitest';
import {
  getRepoPermissions,
  getSession,
  getSessionState,
  listOwners,
  logout,
} from '../github/bff-client';
import { planEditIntent } from '../suggest/edit-intent';
import { authRoutes } from './routes-auth';
import { createGitstubFetch, type GitstubFetch } from './router';
import { createDefaultState, GitstubStateStore, type GitstubFs, type GitstubState } from './state';

/** Minimal in-memory filesystem implementing the gitstub FS subset. */
function createMemoryFs(): GitstubFs & { files: Map<string, string> } {
  const files = new Map<string, string>();
  return {
    files,
    readFile: async (path: string) => {
      const value = files.get(path);
      if (value === undefined) throw new Error(`ENOENT: ${path}`);
      return value;
    },
    writeFile: async (path: string, data: string) => {
      files.set(path, data);
    },
  };
}

/** Build a gitstub fetch over an in-memory state store. */
async function setup(activePersona: string | null): Promise<{ fetchFn: typeof fetch; store: GitstubStateStore }> {
  const store = new GitstubStateStore(createMemoryFs());
  const state: GitstubState = { ...createDefaultState(), activePersona };
  await store.save(state);
  const gitstub = createGitstubFetch(authRoutes(), store) as GitstubFetch;
  return { fetchFn: gitstub as unknown as typeof fetch, store };
}

describe('gitstub auth session', () => {
  it('reads the active persona as the session user', async () => {
    const { fetchFn } = await setup('demo-maintainer');

    const session = await getSession(fetchFn);

    expect(session).toMatchObject({ login: 'demo-maintainer', id: 1001, name: 'Demo Maintainer' });
    expect(session?.expiresAt).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/);
    await expect(getSessionState(fetchFn)).resolves.toMatchObject({
      loginEnabled: true,
      session: { login: 'demo-maintainer' },
    });
  });

  it('reads a signed-out session after logout', async () => {
    const { fetchFn, store } = await setup('demo-contributor');

    await logout(fetchFn);

    await expect(getSession(fetchFn)).resolves.toBeNull();
    await expect(getSessionState(fetchFn)).resolves.toEqual({ session: null, loginEnabled: true });
    expect((await store.load()).activePersona).toBeNull();
  });

  it('answers unauthenticated when no persona is active', async () => {
    const { fetchFn } = await setup(null);

    await expect(getSession(fetchFn)).resolves.toBeNull();
  });
});

describe('gitstub repository permissions', () => {
  it('grants push to the maintainer and contributor but not the outsider', async () => {
    const cases: Array<[string, boolean]> = [
      ['demo-maintainer', true],
      ['demo-contributor', true],
      ['demo-outsider', false],
    ];

    for (const [login, push] of cases) {
      const { fetchFn } = await setup(login);
      const permissions = await getRepoPermissions('demo-lab', 'paper', fetchFn);

      expect(permissions).toMatchObject({
        push,
        installed: true,
        viewerInstalledAll: true,
        defaultBranch: 'main',
        private: false,
        allowForking: true,
      });
    }
  });

  it('plans a branch for writers and a fork for read-only viewers', async () => {
    const cases: Array<[string, 'branch' | 'fork']> = [
      ['demo-maintainer', 'branch'],
      ['demo-contributor', 'branch'],
      ['demo-outsider', 'fork'],
    ];

    for (const [login, kind] of cases) {
      const { fetchFn } = await setup(login);
      const session = await getSession(fetchFn);
      const access = await getRepoPermissions('demo-lab', 'paper', fetchFn);

      expect(planEditIntent({ loginEnabled: true, session, access }), login).toEqual({ kind });
    }
  });

  it('answers unauthenticated without a persona', async () => {
    const { fetchFn } = await setup(null);

    await expect(getRepoPermissions('demo-lab', 'paper', fetchFn)).rejects.toMatchObject({
      code: 'unauthenticated',
      status: 401,
    });
  });
});

describe('gitstub owners', () => {
  it('lists the organization and own account for the maintainer', async () => {
    const { fetchFn } = await setup('demo-maintainer');

    const owners = await listOwners(fetchFn);

    expect(owners.map((owner) => owner.login)).toEqual(['demo-lab', 'demo-maintainer']);
    expect(owners[0]).toMatchObject({ type: 'Organization', allRepos: true });
  });

  it('lists only the own account for contributor and outsider', async () => {
    for (const login of ['demo-contributor', 'demo-outsider']) {
      const { fetchFn } = await setup(login);
      const owners = await listOwners(fetchFn);

      expect(owners.map((owner) => owner.login)).toEqual([login]);
      expect(owners[0]).toMatchObject({ type: 'User', allRepos: false });
    }
  });
});

describe('gitstub router fallback', () => {
  let fetchFn: typeof fetch;

  beforeEach(async () => {
    ({ fetchFn } = await setup('demo-maintainer'));
  });

  it('answers 404 not_found for unmatched /@api paths', async () => {
    const response = await fetchFn('/@api/does-not-exist');

    expect(response.status).toBe(404);
    await expect(response.json()).resolves.toEqual({ error: 'not_found' });
  });

  it('answers 404 not_found for a known path with the wrong method', async () => {
    const response = await fetchFn('/@api/auth/session', { method: 'POST' });

    expect(response.status).toBe(404);
    await expect(response.json()).resolves.toEqual({ error: 'not_found' });
  });
});
