// @vitest-environment jsdom
/**
 * DemoIndex tests: the `/@demo` index renders one section per scenario family
 * in Read, Suggest, Review order, each entry carrying its goal, friction badge
 * and persona label, and swaps Start for Resume/Restart once the scenario
 * namespace already holds data.
 */
import { describe, expect, it } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { DemoIndex } from './DemoIndex';
import { DEMO_GROUPS, getScenario, SCENARIOS } from './scenarios';
import { FRICTION_LABELS } from './scenarios/types';

/**
 * Build a database lister that reports the given database names.
 * @param names - Database names the fake `indexedDB.databases()` returns.
 * @returns A lister suitable for the `listDatabases` prop.
 */
function listNames(names: string[]) {
  return async () => names.map((name) => ({ name }));
}

/**
 * Capitalize the persona key of a demo login such as `demo-outsider`.
 * @param persona - Demo login to label.
 * @returns Human persona label the index is expected to show.
 */
function personaLabelOf(persona: string): string {
  const key = persona.replace(/^demo-/, '');
  return key.charAt(0).toUpperCase() + key.slice(1);
}

/**
 * Find the list entry whose heading matches the given scenario title.
 * @param title - Scenario title to look for.
 * @returns The matching list item.
 */
function findEntry(title: string): HTMLElement {
  const item = screen
    .getAllByRole('listitem')
    .find((node) => within(node).queryByText(title));
  expect(item, `missing list entry for ${title}`).toBeDefined();
  return item as HTMLElement;
}

/**
 * Read the heading text of one group section.
 * @param section - Section element to read.
 * @returns The level-two heading text of that section.
 */
function headingOf(section: HTMLElement): string | null {
  return within(section).getByRole('heading', { level: 2 }).textContent;
}

/**
 * Assert each section lists its own group's scenarios in registry order.
 * @param sections - Group sections in index order.
 */
function expectGroupMembers(sections: HTMLElement[]): void {
  DEMO_GROUPS.forEach((group, index) => {
    const section = within(sections[index]);
    expect(sections[index]).toHaveTextContent(group.framing);
    const expected = SCENARIOS.filter((scenario) => scenario.group === group.id);
    expect(section.getAllByRole('listitem')).toHaveLength(expected.length);
    for (const scenario of expected) {
      expect(section.getByText(scenario.title)).toBeInTheDocument();
    }
  });
}

/**
 * Assert an entry shows its title, goal, badges and details description.
 * @param scenario - Scenario whose entry is checked.
 */
function expectEntryContent(scenario: (typeof SCENARIOS)[number]): void {
  const entry = within(findEntry(scenario.title));
  expect(entry.getByText(scenario.goal)).toBeInTheDocument();
  expect(entry.getByText(FRICTION_LABELS[scenario.friction])).toBeInTheDocument();
  expect(entry.getByText(personaLabelOf(scenario.persona))).toBeInTheDocument();
  expect(entry.getByText(scenario.description)).toBeInTheDocument();
}

describe('DemoIndex layout', () => {
  it('renders one section per group in Read, Suggest, Review order', () => {
    render(<DemoIndex listDatabases={listNames([])} />);

    expect(screen.getByRole('heading', { level: 1, name: /demo/i })).toBeInTheDocument();
    expect(screen.getByText(/nothing is saved to GitHub/i)).toBeInTheDocument();

    const sections = screen.getAllByRole('region');
    expect(sections).toHaveLength(DEMO_GROUPS.length);
    expect(sections.map(headingOf)).toEqual(DEMO_GROUPS.map((group) => group.label));
    expectGroupMembers(sections);
  });

  it('shows the goal, friction badge and persona label on every entry', () => {
    render(<DemoIndex listDatabases={listNames([])} />);

    for (const scenario of SCENARIOS) expectEntryContent(scenario);
  });
});

describe('DemoIndex actions', () => {
  it('links every entry to its scenario', () => {
    render(<DemoIndex listDatabases={listNames([])} />);

    for (const scenario of SCENARIOS) {
      const entry = within(findEntry(scenario.title));
      expect(entry.getByRole('link', { name: /^start$/i })).toHaveAttribute(
        'href',
        `/@demo/${scenario.id}${scenario.startPath}`,
      );
      expect(entry.queryByRole('link', { name: /restart/i })).toBeNull();
    }
  });

  it('offers Resume and Restart instead of Start once stored data exists', async () => {
    render(<DemoIndex listDatabases={listNames(['od-demo-reader-public-gitstub'])} />);

    const stored = within(findEntry(getScenario('reader-public')?.title as string));
    await waitFor(() => {
      expect(stored.getByRole('link', { name: /resume/i })).toBeInTheDocument();
    });
    expect(stored.getByRole('link', { name: /resume/i })).toHaveAttribute(
      'href',
      '/@demo/reader-public/demo-lab/paper',
    );
    expect(stored.getByRole('link', { name: /restart/i })).toHaveAttribute(
      'href',
      '/@demo/reader-public/demo-lab/paper?restart=1',
    );
    expect(stored.queryByRole('link', { name: /^start$/i })).toBeNull();

    const other = within(findEntry(getScenario('reader-tag')?.title as string));
    expect(other.getByRole('link', { name: /^start$/i })).toBeInTheDocument();
    expect(other.queryByRole('link', { name: /restart/i })).toBeNull();
  });
});
