/**
 * `/@demo` index page.
 *
 * Lists every pre-arranged demo scenario grouped by family (Read, Suggest,
 * Review), each entry stating its goal, friction badge and persona. When a
 * scenario's storage namespace already holds data (`indexedDB.databases()`
 * reports a name starting with `od-demo-<id>-`), the entry offers Resume and
 * Restart instead of Start, so reloads continue where the user left off.
 */

import { useEffect, useState } from 'react';
import { DEMO_GROUPS, SCENARIOS } from './scenarios';
import { FRICTION_LABELS } from './scenarios/types';
import type { Scenario } from './scenarios/types';

/** Prefix every demo namespace starts with. */
const PREFIX = 'od-demo-';

/** Display labels of the demo persona logins. */
const PERSONA_LABELS: Record<string, string> = {
  'demo-maintainer': 'Maintainer',
  'demo-contributor': 'Contributor',
  'demo-outsider': 'Outsider',
};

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

/**
 * Turn a scenario persona login into its display label.
 * @param persona - Login such as `demo-outsider`.
 * @returns The label, falling back to the login itself.
 */
export function personaLabel(persona: string): string {
  return PERSONA_LABELS[persona] ?? persona;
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
  const base = `/@demo/${scenario.id}${scenario.startPath}`;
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

/** Props of one scenario card. */
interface ScenarioEntryProps {
  /** Scenario the card describes. */
  scenario: Scenario;
  /** Whether the scenario namespace already holds data. */
  stored: boolean;
}

/**
 * Render one scenario card with its goal, badges, actions and details toggle.
 * @param props - Scenario and whether its namespace holds data.
 * @returns The list item.
 */
function ScenarioEntry({ scenario, stored }: ScenarioEntryProps) {
  return (
    <li className="demo-index-entry">
      <h3 className="demo-entry-title">{scenario.title}</h3>
      <p className="demo-goal">{scenario.goal}</p>
      <p className="demo-index-meta">
        <span className={`demo-friction demo-friction-${scenario.friction}`}>
          {FRICTION_LABELS[scenario.friction]}
        </span>
        <span className="demo-index-persona">{personaLabel(scenario.persona)}</span>
      </p>
      <ScenarioActions scenario={scenario} stored={stored} />
      <details className="demo-details">
        <summary>What this scenario sets up</summary>
        <p>{scenario.description}</p>
      </details>
    </li>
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
      {DEMO_GROUPS.map((group) => (
        <section
          key={group.id}
          className="demo-group"
          aria-labelledby={`demo-group-${group.id}`}
        >
          <h2 id={`demo-group-${group.id}`} className="demo-group-title">
            {group.label}
          </h2>
          <p className="demo-group-framing">{group.framing}</p>
          <ul className="demo-index-list">
            {scenarios
              .filter((scenario) => scenario.group === group.id)
              .map((scenario) => (
                <ScenarioEntry
                  key={scenario.id}
                  scenario={scenario}
                  stored={stored.has(scenario.id)}
                />
              ))}
          </ul>
        </section>
      ))}
    </main>
  );
}
