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
import type { Scenario } from './types';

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
