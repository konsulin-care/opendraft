// @vitest-environment jsdom
/**
 * FilterPopover tests: the active-option badge, toggling kind and reviewer
 * options, resetting to the default filter, hiding the round group without
 * rounds, and closing the panel with Escape or an outside click.
 */
import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';

import type { FilterOptions } from './filter-options';
import { FilterPopover } from './FilterPopover';
import { DEFAULT_FILTER } from './thread-filter';
import type { ThreadFilterSet } from './thread-filter';

const OPTIONS: FilterOptions = {
  reviewers: [
    { value: 'ada', label: 'ada' },
    { value: 'Anonymous', label: 'Anonymous' },
  ],
  sections: [{ value: 'blocks/_intro.qmd', label: 'Introduction' }],
  rounds: [],
};

const OPTIONS_WITH_ROUNDS: FilterOptions = {
  ...OPTIONS,
  rounds: [
    { value: 1, label: 'Round 1' },
    { value: 2, label: 'Round 2' },
  ],
};

/** Build a filter set from the default with selected overrides. */
function filter(patch: Partial<ThreadFilterSet> = {}): ThreadFilterSet {
  return { ...DEFAULT_FILTER, ...patch };
}

/** Render the popover with defaults and return the change spy. */
function renderPopover(
  value: ThreadFilterSet = DEFAULT_FILTER,
  options: FilterOptions = OPTIONS,
) {
  const onChange = vi.fn();
  render(<FilterPopover value={value} onChange={onChange} options={options} />);
  return onChange;
}

/** Open the popover by pressing the filter button. */
function openPopover(): void {
  fireEvent.click(screen.getByTestId('filter-button'));
}

describe('FilterPopover badge', () => {
  it('shows the funnel icon and active option count on the filter button', () => {
    renderPopover(filter({ status: ['open'], kinds: ['suggestion'] }));

    const button = screen.getByTestId('filter-button');
    expect(button).toHaveAttribute('aria-label', 'Filter threads');
    expect(button.querySelector('.lucide-funnel')).not.toBeNull();
    expect(button).not.toHaveTextContent('Filter');
    expect(screen.getByTestId('filter-count')).toHaveTextContent('2');

    fireEvent.click(button);
    expect(button).toHaveAttribute('aria-expanded', 'true');
  });

  it('hides the badge when no option is active', () => {
    renderPopover(filter({ status: [] }));

    expect(screen.queryByTestId('filter-count')).not.toBeInTheDocument();
  });
});

describe('FilterPopover options', () => {
  it('adds a kind beside the checked kind and a reviewer to the people group', () => {
    const onChange = renderPopover(filter({ status: [], kinds: ['suggestion'] }));
    openPopover();

    fireEvent.click(screen.getByTestId('filter-kind-comment'));

    expect(onChange).toHaveBeenCalledWith(
      filter({ status: [], kinds: ['suggestion', 'comment'] }),
    );

    fireEvent.click(screen.getByTestId('filter-reviewer-ada'));

    expect(onChange).toHaveBeenCalledWith(
      filter({
        status: [],
        kinds: ['suggestion'],
        people: { mine: false, mentions: false, reviewers: ['ada'] },
      }),
    );
  });

  it('toggles a selected kind back off', () => {
    const onChange = renderPopover(filter({ status: [], kinds: ['suggestion', 'comment'] }));
    openPopover();

    fireEvent.click(screen.getByTestId('filter-kind-suggestion'));

    expect(onChange).toHaveBeenCalledWith(filter({ status: [], kinds: ['comment'] }));
  });
});

describe('FilterPopover reset and rounds', () => {
  it('resets to the default filter', () => {
    const onChange = renderPopover(
      filter({ status: ['accepted'], kinds: ['comment'], sections: ['blocks/_intro.qmd'] }),
    );
    openPopover();

    fireEvent.click(screen.getByTestId('filter-reset'));

    expect(onChange).toHaveBeenCalledWith(DEFAULT_FILTER);
  });

  it('omits the round group when there are no rounds', () => {
    renderPopover(DEFAULT_FILTER, OPTIONS);
    openPopover();

    expect(screen.queryByTestId('filter-round')).not.toBeInTheDocument();
  });

  it('offers an all-rounds select once there are rounds and sets the round', () => {
    const onChange = renderPopover(DEFAULT_FILTER, OPTIONS_WITH_ROUNDS);
    openPopover();

    const select = screen.getByTestId('filter-round');
    expect(select).toHaveTextContent('All rounds');

    fireEvent.change(select, { target: { value: '2' } });

    expect(onChange).toHaveBeenCalledWith(filter({ round: 2 }));
  });
});

describe('FilterPopover closing', () => {
  it('closes on Escape and on an outside click', () => {
    renderPopover(DEFAULT_FILTER);
    openPopover();

    expect(screen.getByRole('dialog', { name: 'Filter threads' })).toBeInTheDocument();

    fireEvent.keyDown(document, { key: 'Escape' });
    expect(screen.queryByRole('dialog', { name: 'Filter threads' })).not.toBeInTheDocument();

    openPopover();
    expect(screen.getByRole('dialog', { name: 'Filter threads' })).toBeInTheDocument();

    fireEvent.mouseDown(document.body);
    expect(screen.queryByRole('dialog', { name: 'Filter threads' })).not.toBeInTheDocument();
  });
});
