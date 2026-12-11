// @vitest-environment jsdom
/**
 * CompareSummary tests: commit count, manuscript file count and error fallback.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import type { CompareResult } from './github-compare';
import { compareRefs } from './github-compare';
import { CompareSummary } from './CompareSummary';

vi.mock('./github-compare', () => ({ compareRefs: vi.fn() }));

const compareMock = vi.mocked(compareRefs);

const route = {
  owner: 'o',
  repo: 'r',
  compare: { base: 'main', head: 'topic' },
};

const result: CompareResult = {
  mergeBaseSha: 'a'.repeat(40),
  commits: Array.from({ length: 12 }, (_, i) => i.toString(16).padStart(40, '0')),
  totalCommits: 12,
  files: [
    { path: 'manuscripts/alpha.qmd', status: 'modified' },
    { path: 'manuscripts/beta.qmd', status: 'added' },
    { path: 'manuscripts/refs.bib', status: 'modified' },
    { path: 'README.md', status: 'modified' },
  ],
};

describe('CompareSummary', () => {
  beforeEach(() => {
    compareMock.mockReset();
  });

  it('renders commit and manuscript file counts for a compare result', async () => {
    compareMock.mockResolvedValue(result);
    render(<CompareSummary route={route} />);

    expect(
      await screen.findByText('12 commits, 3 manuscript files changed'),
    ).toBeInTheDocument();
    expect(compareMock).toHaveBeenCalledTimes(1);
    expect(compareMock).toHaveBeenCalledWith('o', 'r', 'main', 'topic');
  });

  it('renders nothing when compareRefs fails', async () => {
    compareMock.mockRejectedValue(new Error('rate limited'));
    const { container } = render(<CompareSummary route={route} />);

    await waitFor(() => expect(compareMock).toHaveBeenCalledTimes(1));
    expect(container).toBeEmptyDOMElement();
  });

  it('defaults the head ref to HEAD without a head in the spec', async () => {
    compareMock.mockResolvedValue(result);
    render(<CompareSummary route={{ owner: 'o', repo: 'r', compare: { base: 'main' } }} />);

    await waitFor(() =>
      expect(compareMock).toHaveBeenCalledWith('o', 'r', 'main', 'HEAD'),
    );
  });
});
