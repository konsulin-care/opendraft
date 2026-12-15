/**
 * Seed one demo scenario into gitstub.
 *
 * Boot code installs the storage namespace, creates the gitstub over the
 * namespaced LightningFS, then calls {@link seedScenario} before any app module
 * loads. Seeding creates every declared repository through
 * `@opendraft/git`'s `seedRepo` and persists the persona, pre-arranged pull
 * requests and scenario flags in the gitstub state document.
 */

import type { Gitstub } from '../../gitstub';
import type { Scenario } from './types';

/** The parts of a gitstub the seeder needs. */
export type ScenarioGitstub = Pick<Gitstub, 'repos' | 'state'>;

/**
 * Split an `owner/repo` key into its two segments.
 * @param id - Repository key from the scenario.
 * @returns Owner and repository name.
 */
function splitRepoId(id: string): [owner: string, repo: string] {
  const parts = id.split('/');
  if (parts.length !== 2 || parts[0] === '' || parts[1] === '') {
    throw new Error(`Invalid repository id in scenario: ${id}`);
  }
  return [parts[0], parts[1]];
}

/**
 * Seed the scenario repositories and persist its state.
 *
 * Repositories are created (or re-seeded) with `seedRepo`, so their default
 * branch heads carry the declared manuscript files. The persisted state then
 * carries the scenario persona as the active persona, the declared pull
 * requests, the next free pull number and the scenario flags.
 *
 * @param gitstub - Gitstub instance bound to the scenario storage namespace.
 * @param scenario - Scenario to seed.
 * @returns Resolves once every repository and the state document are written.
 */
export async function seedScenario(
  gitstub: ScenarioGitstub,
  scenario: Scenario,
): Promise<void> {
  for (const [id, spec] of Object.entries(scenario.repos)) {
    const [owner, repo] = splitRepoId(id);
    await gitstub.repos.create(owner, repo, spec);
  }

  const pulls = scenario.pulls ?? [];
  await gitstub.state.update((state) => {
    state.activePersona = scenario.persona;
    state.pulls = pulls;
    state.nextPull = pulls.reduce((next, pull) => Math.max(next, pull.number + 1), 1);
    state.flags = scenario.flags ?? {};
  });
}
