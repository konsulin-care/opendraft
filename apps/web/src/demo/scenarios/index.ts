/**
 * Registry of the in-browser demo scenarios.
 *
 * `/@demo` lists this array and `/@demo/<scenarioId>/...` resolves the id with
 * {@link getScenario}. Every scenario is pre-arranged; there is no live control
 * panel.
 */

import { READER_SCENARIOS } from './reader';
import { REVIEW_SCENARIOS } from './review';
import { SUGGEST_SCENARIOS } from './suggest';
import type { DemoGroup, Scenario } from './types';

/** One scenario family shown as a section on the `/@demo` index. */
export interface DemoGroupInfo {
  /** Group identifier shared with `Scenario.group`. */
  id: DemoGroup;
  /** Heading of the group's section. */
  label: string;
  /** One line explaining what the family demonstrates. */
  framing: string;
}

/** Scenario families in index order. */
export const DEMO_GROUPS: DemoGroupInfo[] = [
  {
    id: 'read',
    label: 'Read',
    framing: 'Read a published manuscript, a compare view or a released tag.',
  },
  {
    id: 'suggest',
    label: 'Suggest',
    framing: 'Suggest a change, fork as an outsider, revise a round or hit a conflict.',
  },
  {
    id: 'review',
    label: 'Review',
    framing: 'Review a round, approve and merge it, or see a refusal and a version tag.',
  },
];

/** Every shipped scenario, in list order. */
export const SCENARIOS: Scenario[] = [
  ...READER_SCENARIOS,
  ...SUGGEST_SCENARIOS,
  ...REVIEW_SCENARIOS,
];

/**
 * Look a scenario up by its URL id.
 * @param id - Scenario id from `/@demo/<id>`, e.g. `reader-public`.
 * @returns The scenario, or undefined when no scenario has that id.
 */
export function getScenario(id: string): Scenario | undefined {
  return SCENARIOS.find((scenario) => scenario.id === id);
}
