// @vitest-environment jsdom
/**
 * DemoIndex tests: the `/@demo` index lists every registered scenario with its
 * title, description and persona, and swaps Start for Resume/Restart once the
 * scenario namespace already holds data.
 */
import { describe, expect, it } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { DemoIndex } from './DemoIndex';
import { getScenario, SCENARIOS } from './scenarios';

/**
 * Build a database lister that reports the given database names.
 * @param names - Database names the fake `indexedDB.databases()` returns.
 * @returns A lister suitable for the `listDatabases` prop.
 */
function listNames(names: string[]) {
  return async () => names.map((name) => ({ name }));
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
 * Assert that one scenario entry carries its description, persona and link.
 * @param scenario - Scenario the entry should describe.
 */
function expectScenarioEntry(scenario: (typeof SCENARIOS)[number]): void {
  const entry = within(findEntry(scenario.title));
  expect(entry.getByText(scenario.description)).toBeInTheDocument();
  expect(entry.getByText(new RegExp(scenario.persona))).toBeInTheDocument();
  expect(entry.getByRole('link', { name: /^(start|resume)$/i })).toHaveAttribute(
    'href',
    `/@demo/${scenario.id}/`,
  );
}

describe('DemoIndex', () => {
  it('lists every registered scenario with title, description, persona and link', () => {
    render(<DemoIndex listDatabases={listNames([])} />);

    expect(screen.getByRole('heading', { name: /demo/i })).toBeInTheDocument();
    expect(screen.getByText(/browser/i)).toBeInTheDocument();
    expect(screen.getByText(/nothing is saved to GitHub/i)).toBeInTheDocument();
    expect(screen.getAllByRole('listitem')).toHaveLength(SCENARIOS.length);

    for (const scenario of SCENARIOS) {
      expectScenarioEntry(scenario);
    }
  });

  it('shows Resume and Restart for a scenario that already has stored data', async () => {
    render(
      <DemoIndex listDatabases={listNames(['od-demo-reader-public-gitstub'])} />,
    );

    const title = (id: string) => getScenario(id)?.title as string;
    const entry = within(findEntry(title('reader-public')));

    await waitFor(() => {
      expect(entry.getByRole('link', { name: /resume/i })).toBeInTheDocument();
    });
    expect(entry.getByRole('link', { name: /resume/i })).toHaveAttribute(
      'href',
      '/@demo/reader-public/',
    );
    expect(entry.getByRole('link', { name: /restart/i })).toHaveAttribute(
      'href',
      '/@demo/reader-public/?restart=1',
    );
    expect(entry.queryByRole('link', { name: /^start$/i })).toBeNull();

    const other = within(findEntry(title('reader-tag')));
    expect(other.getByRole('link', { name: /^start$/i })).toBeInTheDocument();
    expect(other.queryByRole('link', { name: /restart/i })).toBeNull();
  });
});
