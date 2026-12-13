/**
 * Reader scenario registry and seeding guard.
 *
 * The registry must expose the three reader scenarios with unique ids, a
 * persona and a start path, and seeding one must create the declared gitstub
 * repositories with the manuscript files on their default branch heads.
 */

import { describe, expect, it } from 'vitest';
import { MemoryFS } from '@opendraft/git';
import { loadPublicSnapshot } from '../../reader/github-public';
import { createGitstub } from '../../gitstub';
import { getScenario, SCENARIOS } from './index';
import { READER_SCENARIOS } from './reader';
import { seedScenario } from './seed-scenario';
import type { Scenario } from './types';

/** Reader scenario ids the registry has to list. */
const READER_IDS = ['reader-public', 'reader-compare', 'reader-tag'];

/** Owner of every scenario repository. */
const OWNER = 'demo-lab';

/** Repository used by the reader scenarios. */
const REPO = 'paper';

/**
 * Create a fresh gitstub over a memory filesystem.
 * @returns The gitstub.
 */
function makeGitstub(): ReturnType<typeof createGitstub> {
  return createGitstub({ fs: new MemoryFS() });
}

/**
 * Assert that a repository was seeded with manuscript files.
 * @param gitstub - Gitstub holding the repositories.
 * @param scenario - Scenario that declares the repository.
 * @param repository - `owner/repo` key.
 * @param defaultBranch - Branch expected to carry the manuscript.
 */
async function expectManuscriptRepo(
  gitstub: ReturnType<typeof createGitstub>,
  scenario: Scenario,
  repository: string,
  defaultBranch: string,
): Promise<void> {
  const [owner, repo] = repository.split('/');
  expect(await gitstub.repos.has(owner, repo)).toBe(true);
  const branches = await gitstub.repos.listBranches(owner, repo);
  expect(branches.map((branch) => branch.name)).toContain(defaultBranch);

  const files = await readHeadFiles(gitstub, scenario, repository);
  expect(files.get('opendraft.yml')).toContain('manuscripts/paper');
  expect(files.has('manuscripts/paper/article.qmd')).toBe(true);
  expect(files.has('manuscripts/paper/_frontmatter.yml')).toBe(true);
  expect(files.has('manuscripts/references.bib')).toBe(true);
}

/**
 * Read every file of a branch head through the real public reader client.
 * @param gitstub - Gitstub holding the repositories.
 * @param scenario - Scenario that declares the repository.
 * @param repository - `owner/repo` key.
 * @returns Decoded files of the default branch head.
 */
async function readHeadFiles(
  gitstub: ReturnType<typeof createGitstub>,
  scenario: Scenario,
  repository: string,
): Promise<Map<string, string>> {
  const spec = scenario.repos[repository];
  const [owner, repo] = repository.split('/');
  const fetchFn = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const response = await gitstub.handle(new Request(String(input), init));
    if (response === null) throw new Error(`unhandled gitstub request: ${String(input)}`);
    return response;
  }) as typeof fetch;
  const snapshot = await loadPublicSnapshot(owner, repo, spec.defaultBranch, fetchFn);
  return snapshot.files;
}

describe('SCENARIOS', () => {
  it('lists the reader scenarios with unique ids', () => {
    const ids = SCENARIOS.map((scenario) => scenario.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const id of READER_IDS) expect(ids).toContain(id);
  });

  it('declares a persona, a start path and at least one repository per scenario', () => {
    for (const scenario of SCENARIOS) {
      expect(scenario.persona).toBeTruthy();
      expect(scenario.startPath.startsWith('/')).toBe(true);
      expect(Object.keys(scenario.repos).length).toBeGreaterThan(0);
    }
  });

  it('resolves a scenario by id', () => {
    expect(getScenario('reader-public')?.id).toBe('reader-public');
    expect(getScenario('does-not-exist')).toBeUndefined();
  });
});

describe('seedScenario', () => {
  it('creates every declared repository with its manuscript files on the default branch', async () => {
    for (const scenario of READER_SCENARIOS) {
      const gitstub = makeGitstub();
      await seedScenario(gitstub, scenario);

      for (const [repository, spec] of Object.entries(scenario.repos)) {
        await expectManuscriptRepo(gitstub, scenario, repository, spec.defaultBranch);
      }
    }
  });

  it('persists the scenario persona, pulls and flags in the gitstub state', async () => {
    const scenario = getScenario('reader-public') as Scenario;
    const gitstub = makeGitstub();

    await seedScenario(gitstub, scenario);

    const state = await gitstub.state.load();
    expect(state.activePersona).toBe(scenario.persona);
    expect(state.personas[scenario.persona]).toBeDefined();
    expect(state.pulls).toEqual([]);
    expect(state.flags).toEqual({ published: true });
  });
});

describe('seedScenario pull requests', () => {
  it('derives the next pull number from the declared pull requests', async () => {
    const scenario: Scenario = {
      id: 'seed-state',
      title: 'Seed state',
      description: 'Internal fixture for the seeder.',
      persona: 'demo-maintainer',
      startPath: `/${OWNER}/${REPO}`,
      repos: {},
      pulls: [
        {
          number: 4,
          owner: OWNER,
          repo: REPO,
          title: 'Add notes',
          body: '',
          head: 'feature',
          base: 'main',
          url: `https://github.com/${OWNER}/${REPO}/pull/4`,
          state: 'open',
          author: 'demo-contributor',
          createdAt: '2023-11-14T22:13:20Z',
        },
      ],
      flags: { mergeable: false },
    };
    const gitstub = makeGitstub();

    await seedScenario(gitstub, scenario);

    const state = await gitstub.state.load();
    expect(state.pulls).toHaveLength(1);
    expect(state.nextPull).toBe(5);
    expect(state.flags).toEqual({ mergeable: false });
  });
});
