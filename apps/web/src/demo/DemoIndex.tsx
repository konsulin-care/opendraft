/**
 * `/@demo` index page.
 *
 * Lists every pre-arranged demo scenario and links into it. When a scenario's
 * storage namespace already holds data (`indexedDB.databases()` reports a name
 * starting with `od-demo-<id>-`), the entry offers Resume and Restart instead
 * of Start, so reloads continue where the user left off.
 */

import { useEffect, useState } from 'react';
import { SCENARIOS } from './scenarios';
import type { Scenario } from './scenarios/types';

/** Prefix every demo namespace starts with. */
const PREFIX = 'od-demo-';

/** Database names the index inspects. */
export interface DatabaseNames {
  /** Database name, prefixed when it belongs to a demo scenario. */
  name?: string;
}

/** Props accepted by {@link DemoIndex}. */
export interface DemoIndexProps {
  /** Scenarios to list; defaults to the shipped registry. */
  scenarios?: Scenario[];
  /** Database lister; defaults to `indexedDB.databases()`. */
  listDatabases?: () => Promise<DatabaseNames[]>;
}

/** Read database names from the browser, tolerating unsupported browsers. */
async function defaultListDatabases(): Promise<DatabaseNames[]> {
  if (typeof indexedDB === 'undefined' || typeof indexedDB.databases !== 'function') {
    return [];
  }
  try {
    return await indexedDB.databases();
  } catch {
    return [];
  }
}

/**
 * Collect the scenario ids whose namespace already holds a database.
 * @param databases - Database names reported by `indexedDB.databases()`.
 * @param scenarios - Scenarios to check.
 * @returns Ids of the scenarios that have stored data.
 */
export function storedScenarioIds(
  databases: DatabaseNames[],
  scenarios: Scenario[],
): Set<string> {
  const names = databases
    .map((database) => database.name)
    .filter((name): name is string => typeof name === 'string');
  return new Set(
    scenarios
      .map((scenario) => scenario.id)
      .filter((id) => names.some((name) => name.startsWith(`${PREFIX}${id}-`))),
  );
}

/** Links offered by one scenario entry. */
interface ScenarioActionsProps {
  /** Scenario the links point at. */
  scenario: Scenario;
  /** Whether the scenario namespace already holds data. */
  stored: boolean;
}

/**
 * Render the Start link, or Resume and Restart once data exists.
 * @param props - Scenario and whether its namespace holds data.
 * @returns The action links for the entry.
 */
function ScenarioActions({ scenario, stored }: ScenarioActionsProps) {
  const base = `/@demo/${scenario.id}/`;
  if (!stored) {
    return (
      <a className="demo-action" href={base}>
        Start
      </a>
    );
  }
  return (
    <>
      <a className="demo-action" href={base}>
        Resume
      </a>
      <a className="demo-action" href={`${base}?restart=1`}>
        Restart
      </a>
    </>
  );
}

/**
 * Render the `/@demo` scenario index.
 * @param props - Optional scenario list and database lister overrides.
 * @returns The demo index page.
 */
export function DemoIndex({
  scenarios = SCENARIOS,
  listDatabases = defaultListDatabases,
}: DemoIndexProps) {
  const [stored, setStored] = useState<Set<string>>(new Set());

  useEffect(() => {
    let active = true;
    void listDatabases().then((databases) => {
      if (active) setStored(storedScenarioIds(databases, scenarios));
    });
    return () => {
      active = false;
    };
  }, [listDatabases, scenarios]);

  return (
    <main className="demo-index">
      <h1>OpenDraft demo</h1>
      <p>
        Every scenario runs entirely in your browser against a fake GitHub. Nothing is
        saved to GitHub, and your real drafts are never touched.
      </p>
      <ul className="demo-index-list">
        {scenarios.map((scenario) => (
          <li key={scenario.id} className="demo-index-entry">
            <h2>{scenario.title}</h2>
            <p>{scenario.description}</p>
            <p className="demo-index-persona">Persona: @{scenario.persona}</p>
            <ScenarioActions scenario={scenario} stored={stored.has(scenario.id)} />
          </li>
        ))}
      </ul>
    </main>
  );
}
