// @vitest-environment jsdom
/**
 * DemoBanner tests: the bar states the scenario goal, its friction badge and
 * the locked persona with its permission text, lists the same-group siblings as
 * links, keeps Restart and Exit, and calls `onShowGuide` from the Guide button.
 */
import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, within } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { DemoBanner } from './DemoBanner';
import { getScenario, SCENARIOS } from './scenarios';
import { FRICTION_LABELS } from './scenarios/types';
import type { Scenario } from './scenarios/types';

/**
 * Look a scenario up by id, failing loudly when the registry lacks it.
 * @param id - Scenario id to resolve.
 * @returns The resolved scenario.
 */
function scenario(id: string): Scenario {
  const found = getScenario(id);
  if (!found) throw new Error(`missing scenario ${id}`);
  return found;
}

/**
 * Collect the scenarios that share a scenario's group.
 * @param target - Scenario whose siblings are listed.
 * @returns The other scenarios of the same group.
 */
function siblingsOf(target: Scenario): Scenario[] {
  return SCENARIOS.filter(
    (candidate) => candidate.group === target.group && candidate.id !== target.id,
  );
}

describe('DemoBanner content', () => {
  it('shows the goal, friction badge and locked persona with its permission text', () => {
    const target = scenario('reader-public');
    render(<DemoBanner scenario={target} siblings={siblingsOf(target)} />);

    const banner = screen.getByTestId('demo-banner');
    expect(within(banner).getByText(target.goal)).toBeInTheDocument();
    expect(within(banner).getByText(FRICTION_LABELS[target.friction])).toBeInTheDocument();
    expect(within(banner).getByText('Outsider')).toBeInTheDocument();
    expect(within(banner).getByText(/read-only and must fork/i)).toBeInTheDocument();
    expect(within(banner).queryByRole('combobox')).toBeNull();
    expect(within(banner).queryByLabelText('Persona')).toBeNull();
  });

  it('calls the show-guide handler from the Guide button', () => {
    const target = scenario('contributor-submit');
    const onShowGuide = vi.fn();
    render(
      <DemoBanner
        scenario={target}
        siblings={siblingsOf(target)}
        onShowGuide={onShowGuide}
      />,
    );

    const banner = screen.getByTestId('demo-banner');
    expect(within(banner).getByText('Contributor')).toBeInTheDocument();
    expect(within(banner).getByText(/can open a pull request/i)).toBeInTheDocument();
    fireEvent.click(within(banner).getByRole('button', { name: /guide/i }));
    expect(onShowGuide).toHaveBeenCalledTimes(1);
  });
});

describe('DemoBanner links', () => {
  it('lists same-group siblings as links and keeps Restart and Exit', () => {
    const target = scenario('approve-merge');
    const siblings = siblingsOf(target);
    render(<DemoBanner scenario={target} siblings={siblings} />);

    const banner = screen.getByTestId('demo-banner');
    expect(within(banner).getByText('Switch scenario')).toBeInTheDocument();
    for (const sibling of siblings) {
      expect(within(banner).getByRole('link', { name: sibling.title })).toHaveAttribute(
        'href',
        `/@demo/${sibling.id}${sibling.startPath}`,
      );
    }
    expect(within(banner).getByText('Maintainer')).toBeInTheDocument();
    expect(within(banner).getByText(/can merge and tag/i)).toBeInTheDocument();
    expect(within(banner).getByRole('link', { name: /restart/i })).toHaveAttribute(
      'href',
      '?restart=1',
    );
    expect(within(banner).getByRole('link', { name: /exit/i })).toHaveAttribute(
      'href',
      '/@demo',
    );
  });
});
