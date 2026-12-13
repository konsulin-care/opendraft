/**
 * Reader scenario registry and seeding guard.
 *
 * The registry must expose the three reader scenarios with unique ids, a
 * persona and a start path, and seeding one must create the declared gitstub
 * repositories with the manuscript files on their default branch heads.
 */

import { webcrypto } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { mergeTree } from '@opendraft/manuscript';
import { MemoryFS } from '@opendraft/git';
import { loadPublicSnapshot } from '../../reader/github-public';
import { createGitstub } from '../../gitstub';
import { getScenario, SCENARIOS } from './index';
import { READER_SCENARIOS } from './reader';
import { seedScenario } from './seed-scenario';
import type { Scenario } from './types';

if (!globalThis.crypto?.subtle) {
  Object.defineProperty(globalThis, 'crypto', { value: webcrypto, configurable: true });
}

/** Reader scenario ids the registry has to list. */
const READER_IDS = ['reader-public', 'reader-compare', 'reader-tag'];

/** Suggestion scenario ids and the persona each one acts as. */
const SUGGEST_PERSONAS: Record<string, string> = {
  'contributor-submit': 'demo-contributor',
  'outsider-fork': 'demo-outsider',
  'revision-needed': 'demo-contributor',
  'update-conflict': 'demo-contributor',
};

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
  return readRefFiles(gitstub, repository, spec.defaultBranch);
}

/**
 * Read every file of one ref through the real public reader client.
 * @param gitstub - Gitstub holding the repositories.
 * @param repository - `owner/repo` key.
 * @param ref - Branch, tag or commit sha to read.
 * @returns Decoded files of the ref head.
 */
async function readRefFiles(
  gitstub: ReturnType<typeof createGitstub>,
  repository: string,
  ref: string,
): Promise<Map<string, string>> {
  const [owner, repo] = repository.split('/');
  const fetchFn = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const response = await gitstub.handle(new Request(String(input), init));
    if (response === null) throw new Error(`unhandled gitstub request: ${String(input)}`);
    return response;
  }) as typeof fetch;
  const snapshot = await loadPublicSnapshot(owner, repo, ref, fetchFn);
  const files = new Map(snapshot.files);
  for (const entry of snapshot.tree ?? []) {
    if (files.has(entry.path) || !snapshot.fetchBlob) continue;
    files.set(entry.path, await snapshot.fetchBlob(entry.path, entry.sha));
  }
  return files;
}

/**
 * Collect every conflict segment of a merge result.
 * @param merged - Three-way merge result.
 * @returns Conflict segments across all merged files.
 */
function collectConflicts(
  merged: Awaited<ReturnType<typeof mergeTree>>,
): Array<{ kind: string; hunk: { path: string } }> {
  return merged.files.flatMap((file) =>
    file.segments.filter((segment) => segment.kind === 'conflict'),
  );
}

describe('SCENARIOS', () => {
  it('lists the reader scenarios with unique ids', () => {
    const ids = SCENARIOS.map((scenario) => scenario.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const id of READER_IDS) expect(ids).toContain(id);
  });

  it('lists the suggestion scenarios with their personas', () => {
    const ids = SCENARIOS.map((scenario) => scenario.id);
    for (const [id, persona] of Object.entries(SUGGEST_PERSONAS)) {
      expect(ids).toContain(id);
      expect(getScenario(id)?.persona).toBe(persona);
    }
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
  it('seeds the revision-needed pull with a changes-requested review', async () => {
    const scenario = getScenario('revision-needed') as Scenario;
    const gitstub = makeGitstub();

    await seedScenario(gitstub, scenario);

    const pull = scenario.pulls?.[0];
    expect(pull?.state).toBe('open');
    expect((pull as { reviewState?: string } | undefined)?.reviewState).toBe(
      'changes_requested',
    );

    const state = await gitstub.state.load();
    expect(state.pulls).toHaveLength(1);
  });
});

describe('seedScenario pull numbering', () => {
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

describe('update-conflict seeding', () => {
  it('creates a default and suggestion branch that conflict on the same block', async () => {
    const scenario = getScenario('update-conflict') as Scenario;
    const repository = Object.keys(scenario.repos)[0];
    const spec = scenario.repos[repository];
    const gitstub = makeGitstub();

    await seedScenario(gitstub, scenario);

    const branchNames = (await gitstub.repos.listBranches(OWNER, REPO)).map(
      (branch) => branch.name,
    );
    expect(branchNames).toContain(spec.defaultBranch);
    expect(branchNames).toContain('suggestion');

    const base = await readRefFiles(gitstub, repository, 'base');
    const remote = await readRefFiles(gitstub, repository, spec.defaultBranch);
    const local = await readRefFiles(gitstub, repository, 'suggestion');
    const merged = await mergeTree({ base, remote, local });
    const conflicts = collectConflicts(merged);

    expect(conflicts.length).toBeGreaterThan(0);
    expect(conflicts[0]).toMatchObject({
      kind: 'conflict',
      hunk: { path: 'manuscripts/paper/blocks/001-introduction.qmd' },
    });
  });
});
