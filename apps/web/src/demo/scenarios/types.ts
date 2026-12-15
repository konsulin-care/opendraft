/**
 * Declarative description of an in-browser demo scenario.
 *
 * A scenario is pre-arranged: instead of hand-editing files or forcing
 * conflicts during manual QA, it declares the fake upstream repositories, the
 * persona that acts on them and the app path the demo opens. The boot code
 * seeds those repositories into gitstub and persists the persona, prepares the
 * declared pull requests and applies the scenario flags.
 */

import type { RepoSpec } from '@opendraft/git';
import type { GitstubPull, GitstubScenarioFlags } from '../../gitstub/state';

/** One demo scenario. */
export interface Scenario {
  /** URL-safe identifier, also the `/@demo/<id>` segment. */
  id: string;
  /** Short human-readable title for the scenario list. */
  title: string;
  /** One-paragraph explanation of what the scenario demonstrates. */
  description: string;
  /** Login of the persona the scenario starts as. */
  persona: string;
  /**
   * App path the scenario opens, relative to the demo base. The app sees this
   * as a plain route such as `/demo-lab/paper`.
   */
  startPath: string;
  /** Repositories keyed by `owner/repo` and seeded into gitstub. */
  repos: Record<string, RepoSpec>;
  /** Pull requests pre-arranged in the fake upstream. */
  pulls?: GitstubPull[];
  /** Scenario switches applied to the gitstub state. */
  flags?: GitstubScenarioFlags;
}
