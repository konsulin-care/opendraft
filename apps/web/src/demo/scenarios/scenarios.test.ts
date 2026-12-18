/**
 * Scenario registry and seeding guard: all twelve scenarios with unique ids, a
 * persona and a start path, and seeding creates the declared repositories.
 */

import { webcrypto } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { mergeTree } from '@opendraft/manuscript';
import { checkSession, parseSession } from '@opendraft/review';
import { mergePull } from '../../github/bff-review';
import { findSuggestionPull, listSuggestionBranches } from '../../github/bff-suggest';
import { draftPrefix } from '../../suggest/branches';
import { getScenario, SCENARIOS } from './index';
import { READER_SCENARIOS } from './reader';
import { REVIEW_SCENARIOS } from './review';
import {
  collectConflicts,
  expectManuscriptRepo,
  gitstubFetch,
  makeGitstub,
  readRefFiles,
  sourceTestIds,
} from './scenario-test-kit';
import { seedScenario } from './seed-scenario';
import { SUGGEST_SCENARIOS } from './suggest';
import { FRICTION_LABELS, type Scenario } from './types';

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
/** Review scenario ids the registry has to list. */
const REVIEW_IDS = ['maintainer-round', 'approve-merge', 'merge-head-moved', 'merge-not-mergeable', 'version-tag'];

/** Friction values a scenario may declare. */
const FRICTIONS = ['happy', 'changes-requested', 'conflict', 'stale', 'read-only'];

const OWNER = 'demo-lab';
const REPO = 'paper';

describe('SCENARIOS', () => {
  it('lists all twelve scenarios with unique ids', () => {
    const ids = SCENARIOS.map((scenario) => scenario.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(ids).toHaveLength(12);
    const expected = [...READER_IDS, ...Object.keys(SUGGEST_PERSONAS), ...REVIEW_IDS];
    for (const id of expected) expect(ids).toContain(id);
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

describe('scenario metadata', () => {
  it('declares a group, goal, friction and tour steps for every scenario', () => {
    for (const { id, group, goal, friction, steps } of SCENARIOS) {
      expect(group, id).toBeTruthy();
      expect(goal.length, id).toBeGreaterThan(0);
      expect(FRICTIONS).toContain(friction);
      expect(steps.length, id).toBeGreaterThan(0);
      for (const step of steps) {
        expect(step.target, id).toBeTruthy();
        expect(step.note.length, id).toBeGreaterThan(0);
      }
    }
  });

  it('labels changes-requested and tags revision-needed with it', () => {
    expect(FRICTION_LABELS['changes-requested']).toBe('changes requested');
    expect(getScenario('revision-needed')?.friction).toBe('changes-requested');
  });

  it('points every step target and action click at a data-testid in app sources', () => {
    const ids = sourceTestIds();
    for (const { id, steps } of SCENARIOS) {
      for (const step of steps) {
        expect(ids.has(step.target), `${id}: ${step.target}`).toBe(true);
        if (step.action) {
          expect(ids.has(step.action.click), `${id}: click ${step.action.click}`).toBe(true);
        }
      }
    }
  });

  it('assigns each scenario the group of its family module', () => {
    for (const scenario of READER_SCENARIOS) expect(scenario.group).toBe('read');
    for (const scenario of SUGGEST_SCENARIOS) expect(scenario.group).toBe('suggest');
    for (const scenario of REVIEW_SCENARIOS) expect(scenario.group).toBe('review');
  });
});

describe('tour step scripts', () => {
  const script = (id: string) =>
    (getScenario(id) as Scenario).steps.map(({ target, action, waitFor }) => ({
      target,
      click: action?.click,
      waitFor: waitFor ?? 0,
    }));

  it.each<[string, [string, string | undefined][], number[]]>([
    ['revision-needed', [['review-sidebar', undefined], ['reader-action-icon', 'reader-action-icon'], ['manuscript-view', undefined]], [2]],
    ['update-conflict', [['freshness-banner', undefined], ['freshness-update', 'freshness-update'], ['conflict-file-view', undefined]], [0, 2]],
    ['merge-not-mergeable', [['proposal-review', undefined], ['approve-merge-open', 'approve-merge-open'], ['approve-merge-submit', 'approve-merge-submit']], []],
  ])('runs the %s step script', (id, pairs, waitIndices) => {
    const steps = script(id);
    expect(steps.map((step) => [step.target, step.click])).toEqual(pairs);
    for (const index of waitIndices) expect(steps[index].waitFor).toBeGreaterThan(0);
  });

  it('opens the approve dialog before approve-merge-submit in the merge scenarios', () => {
    for (const id of ['approve-merge', 'merge-head-moved', 'merge-not-mergeable', 'version-tag']) {
      const targets = script(id).map((step) => step.target);
      expect(targets.indexOf('approve-merge-open'), id).toBeGreaterThanOrEqual(0);
      expect(targets.indexOf('approve-merge-open'), id).toBeLessThan(targets.indexOf('approve-merge-submit'));
    }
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
    expect((pull as { reviewState?: string } | undefined)?.reviewState).toBe('changes_requested');
    expect((await gitstub.state.load()).pulls).toHaveLength(1);
  });
});

describe('seedScenario review sessions', () => {
  it.each(['revision-needed', 'maintainer-round'])(
    'seeds a valid maintainer review session on %s default branch',
    async (scenarioId) => {
      const scenario = getScenario(scenarioId) as Scenario;
      const gitstub = makeGitstub();
      await seedScenario(gitstub, scenario);
      const repository = Object.keys(scenario.repos)[0];
      const files = await readRefFiles(gitstub, repository, scenario.repos[repository].defaultBranch);
      const entries = [...files.keys()].filter((path) =>
        /^manuscripts\/paper\/_review\/\d{8}-\d{6}-demo-maintainer\.yml$/.test(path),
      );
      expect(entries).toHaveLength(1);
      const path = entries[0];
      const content = files.get(path) ?? '';
      const parsed = parseSession(content);
      expect(parsed.ok).toBe(true);
      if (!parsed.ok) return;
      expect(checkSession(path, parsed.session)).toEqual([]);
      expect(parsed.session.base).toMatch(/^[0-9a-f]{40}$/);
      expect(parsed.session.items).toHaveLength(1);
      const item = parsed.session.items[0];
      expect(item).toMatchObject({
        id: expect.stringMatching(/^demo-maintainer-/),
        file: 'blocks/_001-introduction.qmd',
      });
      if (!('exact' in item) || item.exact === undefined) return;
      expect(item.start).toBeTypeOf('number');
      expect(item.end).toBeTypeOf('number');
      const block = files.get('manuscripts/paper/blocks/_001-introduction.qmd') ?? '';
      const points = Array.from(block);
      expect(points.slice(item.start ?? 0, item.end ?? 0).join('')).toBe(item.exact);
      expect(item.exact).toContain('Coastal communities face rising seas');
    },
  );
});

describe('seedScenario pull numbering', () => {
  it('derives the next pull number from the declared pull requests', async () => {
    const scenario: Scenario = {
      id: 'seed-state',
      title: 'Seed state',
      description: 'Internal fixture for the seeder.',
      group: 'suggest',
      goal: 'Seed a single pull request.',
      friction: 'happy',
      steps: [{ target: 'app', note: 'Fixture step.' }],
      persona: 'demo-maintainer',
      startPath: `/${OWNER}/${REPO}`,
      repos: {},
      pulls: [
        {
          number: 4, owner: OWNER, repo: REPO, title: 'Add notes', body: '',
          head: 'feature', base: 'main', url: `https://github.com/${OWNER}/${REPO}/pull/4`,
          state: 'open', author: 'demo-contributor', createdAt: '2023-11-14T22:13:20Z',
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

describe('review scenario merging', () => {
  it.each([
    ['merge-not-mergeable', 'not-mergeable'],
    ['merge-head-moved', 'head-moved'],
  ])('seeds %s so merging reports %s', async (id, kind) => {
    const scenario = getScenario(id) as Scenario;
    const pull = scenario.pulls?.[0];
    expect(pull).toBeDefined();
    const gitstub = makeGitstub();
    await seedScenario(gitstub, scenario);
    const fetchFn = gitstubFetch(gitstub);
    const found = await findSuggestionPull(OWNER, REPO, pull?.head ?? '', fetchFn);
    expect(found?.headSha).toBeTruthy();
    await expect(mergePull(OWNER, REPO, pull?.number ?? 0, found?.headSha ?? '', fetchFn)).resolves.toEqual({ kind });
  });
});

describe('update-conflict seeding', () => {
  it('creates a default and contribution branch that conflict on the same block', async () => {
    const scenario = getScenario('update-conflict') as Scenario;
    const repository = Object.keys(scenario.repos)[0];
    const spec = scenario.repos[repository];
    const gitstub = makeGitstub();
    await seedScenario(gitstub, scenario);
    expect(scenario.startPath).toBe('/');
    expect(scenario.flags?.resumeDraft).toBe(true);
    const branchNames = (await gitstub.repos.listBranches(OWNER, REPO)).map((b) => b.name);
    expect(branchNames).toContain(spec.defaultBranch);
    expect(branchNames).toContain('od-demo-contributor/20231114-222000');
    const fetchFn = gitstubFetch(gitstub);
    const branches = await listSuggestionBranches(OWNER, REPO, draftPrefix('demo-contributor'), fetchFn);
    expect(branches.map((branch) => branch.name)).toContain('od-demo-contributor/20231114-222000');
    const found = await findSuggestionPull(OWNER, REPO, `${OWNER}:od-demo-contributor/20231114-222000`, fetchFn);
    expect(found?.number).toBe(3);
    const base = await readRefFiles(gitstub, repository, 'base');
    const remote = await readRefFiles(gitstub, repository, spec.defaultBranch);
    const local = await readRefFiles(gitstub, repository, 'od-demo-contributor/20231114-222000');
    const conflicts = collectConflicts(await mergeTree({ base, remote, local }));
    expect(conflicts.length).toBeGreaterThan(0);
    expect(conflicts[0]).toMatchObject({
      kind: 'conflict',
      hunk: { path: 'manuscripts/paper/blocks/_001-introduction.qmd' },
    });
  });
});
