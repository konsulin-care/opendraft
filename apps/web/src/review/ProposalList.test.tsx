// @vitest-environment jsdom
/**
 * ProposalList tests: the title and author of every open proposal and the
 * "Review changes" action that opens the proposal's reader review path.
 */
import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';

import type { Proposal } from '../github/bff-review';
import { ProposalList } from './ProposalList';

const HEAD = 'a'.repeat(40);

const PROPOSAL: Proposal = {
  number: 7,
  title: 'Review session for intro',
  author: 'ada',
  headRef: 'od-ada/review-20260101-120000',
  headLabel: 'ada:od-ada/review-20260101-120000',
  headSha: HEAD,
  url: 'https://github.example/octocat/draft/pull/7',
};

/** Render the list with the shared proposal. */
function renderList(overrides: Partial<Parameters<typeof ProposalList>[0]> = {}) {
  const onOpen = vi.fn();
  render(
    <ProposalList
      owner="o"
      repo="r"
      proposals={[PROPOSAL]}
      onOpen={onOpen}
      {...overrides}
    />,
  );
  return { onOpen };
}

describe('ProposalList', () => {
  it('shows the title and author of every open proposal', () => {
    renderList();

    expect(screen.getAllByTestId('proposal-row')).toHaveLength(1);
    expect(screen.getByTestId('proposal-title')).toHaveTextContent(
      'Review session for intro',
    );
    expect(screen.getByTestId('proposal-author')).toHaveTextContent('ada');
  });

  it('navigates to the review path on Review changes', () => {
    const { onOpen } = renderList();
    const action = screen.getByTestId('proposal-review');

    expect(action).toHaveTextContent('Review changes');
    expect(action.getAttribute('href')).toBe(`/o/r/tree/${HEAD}?review=7`);

    fireEvent.click(action);

    expect(onOpen).toHaveBeenCalledWith(`/o/r/tree/${HEAD}?review=7`);
  });

  it('shows an empty notice instead of an empty list', () => {
    renderList({ proposals: [] });

    expect(screen.queryByTestId('proposal-list')).not.toBeInTheDocument();
    expect(screen.getByTestId('proposal-list-empty')).toHaveTextContent('No open proposals');
  });
});
