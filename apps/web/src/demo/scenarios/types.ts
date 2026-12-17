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

/** Family of scenarios a scenario belongs to. */
export type DemoGroup = 'read' | 'suggest' | 'review';

/** Friction a scenario demonstrates, used for the badge on the index and bar. */
export type DemoFriction = 'happy' | 'changes-requested' | 'conflict' | 'stale' | 'read-only';

/** One step of a scenario's spotlight tour. */
export interface DemoTourStep {
  /** `data-testid` of the element to highlight. */
  target: string;
  /** What the visitor should notice or do on this step. */
  note: string;
  /** Outcome to expect after acting, when the scenario is about a refusal. */
  expect?: string;
  /** Action to run before advancing past this step. */
  action?: {
    /** `data-testid` of the element to click when the visitor presses Next or Finish. */
    click: string;
  };
  /**
   * Milliseconds to poll for the target before skipping it. Absent or 0 keeps
   * the immediate skip when the target is missing.
   */
  waitFor?: number;
}

/** Human-readable label of each friction value. */
export const FRICTION_LABELS: Record<DemoFriction, string> = {
  happy: 'happy path',
  'changes-requested': 'changes requested',
  conflict: 'conflict',
  stale: 'stale head',
  'read-only': 'read only',
};

/** One demo scenario. */
export interface Scenario {
  /** URL-safe identifier, also the `/@demo/<id>` segment. */
  id: string;
  /** Short human-readable title for the scenario list. */
  title: string;
  /** One-paragraph explanation of what the scenario demonstrates. */
  description: string;
  /** Family the scenario belongs to. */
  group: DemoGroup;
  /** One imperative line stating what the scenario is for. */
  goal: string;
  /** Friction the scenario demonstrates. */
  friction: DemoFriction;
  /** Spotlight tour steps, in reading order. */
  steps: DemoTourStep[];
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
