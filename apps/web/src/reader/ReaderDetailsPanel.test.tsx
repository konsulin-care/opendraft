// @vitest-environment jsdom
/**
 * ReaderDetailsPanel tests: the panel lists the published repository, shows
 * the current manuscript read-only, and switches manuscripts through the
 * shared picker.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, renderHook, screen, waitFor, within } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import type { Proposal } from '../github/bff-review';
import { setEditorMode, useEditorMode } from '../review/editor-mode';
import { ReaderDetailsPanel, ReaderProposalsProvider } from './ReaderDetailsPanel';

const REPO = 'konsulin-care/citizen-science';

const HEAD = 'a'.repeat(40);

const PROPOSAL: Proposal = {
  number: 7,
  title: 'Review session for intro',
  author: 'ada',
  headRef: 'od-ada/review-20260101-120000',
  headLabel: 'ada:od-ada/review-20260101-120000',
  headSha: HEAD,
  url: 'https://github.example/konsulin-care/citizen-science/pull/7',
};

const MANUSCRIPTS = [
  { id: 'alpha', title: 'Alpha study' },
  { id: 'beta', title: 'Beta study' },
];

/** Render the panel with spies and a selected manuscript. */
function renderPanel(
  overrides: Partial<Parameters<typeof ReaderDetailsPanel>[0]> = {},
  proposals: readonly Proposal[] | null = null,
) {
  const onSelect = vi.fn();
  const onSelectAll = vi.fn();
  const onClose = vi.fn();
  render(
    <ReaderProposalsProvider proposals={proposals}>
      <ReaderDetailsPanel
        id="reader-details"
        repo={REPO}
        manuscripts={MANUSCRIPTS}
        selectedId="alpha"
        onSelect={onSelect}
        onSelectAll={onSelectAll}
        onClose={onClose}
        {...overrides}
      />
    </ReaderProposalsProvider>,
  );
  return { onSelect, onSelectAll, onClose };
}

describe('ReaderDetailsPanel repository row', () => {
  it('links the published repository in a new tab', () => {
    renderPanel();

    const link = screen.getByRole('link', { name: new RegExp(REPO) });
    expect(link).toHaveAttribute('href', `https://github.com/${REPO}`);
    expect(link).toHaveAttribute('target', '_blank');
    expect(link).toHaveAttribute('rel', 'noopener noreferrer');
  });
});

describe('ReaderDetailsPanel open proposals', () => {
  it('lists open proposals with their review links for a signed-in reader', () => {
    renderPanel({}, [PROPOSAL]);

    expect(screen.getByText('Open proposals (1)')).toBeDefined();
    expect(screen.getByText('Review session for intro')).toBeDefined();
    const review = screen.getByRole('link', { name: 'Review changes' });
    expect(review).toHaveAttribute(
      'href',
      `/konsulin-care/citizen-science/tree/${HEAD}?review=7`,
    );
  });

  it('shows no proposals section for an anonymous reader', () => {
    renderPanel();

    expect(screen.queryByText(/Open proposals/)).toBeNull();
    expect(screen.queryByRole('link', { name: 'Review changes' })).toBeNull();
  });
});

describe('ReaderDetailsPanel mode row', () => {
  afterEach(() => {
    act(() => setEditorMode('editing'));
  });

  it('shows the Mode switch bound to the shared mode', () => {
    act(() => setEditorMode('suggesting'));
    const probe = renderHook(() => useEditorMode());
    renderPanel();

    const group = screen.getByRole('group', { name: 'Mode' });
    const suggesting = within(group).getByRole('button', { name: 'Suggesting' });
    const commenting = within(group).getByRole('button', { name: 'Commenting' });
    expect(suggesting).toHaveAttribute('aria-pressed', 'true');
    expect(commenting).toHaveAttribute('aria-pressed', 'false');

    fireEvent.click(commenting);

    expect(probe.result.current.mode).toBe('commenting');
    expect(within(group).getByRole('button', { name: 'Commenting' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
  });
});

describe('ReaderDetailsPanel manuscript row', () => {
  it('shows the current manuscript read-only and opens the picker', () => {
    renderPanel();

    expect(screen.queryByRole('textbox')).toBeNull();
    expect(screen.getByText('Alpha study')).toBeDefined();

    fireEvent.click(screen.getByRole('button', { name: 'Choose manuscript' }));
    expect(screen.getByRole('dialog', { name: 'Select manuscript' })).toBeDefined();
  });

  it('selects a manuscript from the picker and closes it', async () => {
    const { onSelect } = renderPanel();

    fireEvent.click(screen.getByRole('button', { name: 'Choose manuscript' }));
    fireEvent.click(screen.getByRole('button', { name: /Beta study/ }));

    expect(onSelect).toHaveBeenCalledWith('beta');
    await waitFor(() =>
      expect(screen.queryByRole('dialog', { name: 'Select manuscript' })).toBeNull(),
    );
  });
});
