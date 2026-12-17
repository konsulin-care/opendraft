/**
 * Boot-time helper that resumes a demo scenario's draft suggestion.
 *
 * Reads the scenario's upstream repository, resolves the signed-in viewer and
 * their edit plan, and starts or resumes the suggestion when the viewer may
 * edit. The resulting project id is stored as the active project so the editor
 * opens with the contributor draft loaded, without navigating.
 */

import type { BffSession, RepoPermissions } from '../github/bff-client';
import { getRepoPermissions, getSession as fetchSession } from '../github/bff-client';
import { planEditIntent } from '../suggest/edit-intent';
import type { StartSuggestionInput, StartSuggestionResult } from '../suggest/start';
import type { Scenario } from './scenarios/types';

/** Key under which the editor stores the project to open on `/`. */
const ACTIVE_PROJECT_KEY = 'opendraft:active-project';

/** Injectable dependencies of {@link resumeScenarioDraft}. */
export interface ResumeScenarioDraftDeps {
  /** Read the signed-in session, or null when anonymous. */
  getSession?: () => Promise<BffSession | null>;
  /** Read repository permissions and installation state. */
  getAccess?: (owner: string, repo: string) => Promise<RepoPermissions>;
  /** Start or resume a suggestion from an accepted edit plan. */
  start?: (input: StartSuggestionInput) => Promise<StartSuggestionResult>;
  /** Storage that receives the active project id. */
  storage?: Pick<Storage, 'setItem'>;
}

/** Start a suggestion through the browser-wired dependencies. */
async function defaultStart(input: StartSuggestionInput): Promise<StartSuggestionResult> {
  const [{ createStartDeps }, { startSuggestion }] = await Promise.all([
    import('../suggest/browser-deps'),
    import('../suggest/start'),
  ]);
  return startSuggestion(input, await createStartDeps());
}

/** Split an `owner/repo` repository key into its parts. */
function parseRepoKey(key: string): { owner: string; repo: string } | null {
  const slash = key.indexOf('/');
  if (slash <= 0 || slash === key.length - 1) return null;
  return { owner: key.slice(0, slash), repo: key.slice(slash + 1) };
}

/**
 * Resume the draft suggestion of a demo scenario and store its active project.
 *
 * Resolves the upstream from the scenario's first `repos` key, reads the
 * session and repository permissions, and plans the edit intent. When the plan
 * is `branch` or `fork`, starts or resumes the suggestion and stores the
 * returned project id under `opendraft:active-project` in the supplied storage
 * without navigating.
 *
 * @param scenario - Demo scenario whose first repository is the upstream.
 * @param deps - Injectable session, access, start and storage dependencies.
 * @returns The activated project id, or null when no draft was resumed.
 */
export async function resumeScenarioDraft(
  scenario: Scenario,
  deps: ResumeScenarioDraftDeps = {},
): Promise<string | null> {
  const {
    getSession = fetchSession,
    getAccess = getRepoPermissions,
    start = defaultStart,
    storage = window.localStorage,
  } = deps;

  const repoKey = Object.keys(scenario.repos)[0];
  const upstream = repoKey === undefined ? null : parseRepoKey(repoKey);
  if (upstream === null) return null;

  const session = await getSession();
  const access = session === null ? null : await getAccess(upstream.owner, upstream.repo);
  const plan = planEditIntent({ loginEnabled: true, session, access });

  if (plan.kind !== 'branch' && plan.kind !== 'fork') return null;
  if (session === null || access === null) return null;

  const result = await start({
    upstream,
    session,
    plan: plan.kind,
    access,
  });
  storage.setItem(ACTIVE_PROJECT_KEY, result.projectId);
  return result.projectId;
}
