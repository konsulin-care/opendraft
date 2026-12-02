// @vitest-environment jsdom
import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { ManuscriptList } from './ManuscriptList';
import type { ManuscriptListEntry } from '../../project/manuscript-list';

/** Two registered entries plus one registrable folder absent from the config. */
const ENTRIES: ManuscriptListEntry[] = [
  { id: 'alpha', title: 'Alpha Paper', registered: true, published: false },
  { id: 'beta', title: 'Beta Paper', registered: true, published: true },
  { id: 'gamma', title: 'gamma', registered: false, published: false },
];

/**
 * Render the list with spy handlers.
 *
 * @param overrides - Replace individual handlers with known spies.
 * @returns The spies in use.
 */
function renderList(overrides: Partial<Parameters<typeof ManuscriptList>[0]> = {}) {
  const onSelect = overrides.onSelect ?? vi.fn<(id: string) => void>();
  const onNew = overrides.onNew ?? vi.fn();
  const onRegister = overrides.onRegister ?? vi.fn<(id: string) => void>();
  render(
    <ManuscriptList
      entries={ENTRIES}
      activeId="alpha"
      onSelect={onSelect}
      onNew={onNew}
      onRegister={onRegister}
    />,
  );
  return { onSelect, onNew, onRegister };
}

describe('manuscript list rows', () => {
  it('renders one row per entry with title and id', () => {
    renderList();

    expect(screen.getByText('Alpha Paper')).toBeTruthy();
    expect(screen.getByText('alpha')).toBeTruthy();
    expect(screen.getByText('Beta Paper')).toBeTruthy();
    expect(screen.getAllByText('gamma')).toHaveLength(2);
  });

  it('marks the active row aria-current=page and calls onSelect on click', () => {
    const { onSelect } = renderList();

    const active = screen.getByRole('button', { name: /Alpha Paper/ });
    expect(active.getAttribute('aria-current')).toBe('page');
    expect(
      screen.getByRole('button', { name: /Beta Paper/ }).getAttribute('aria-current'),
    ).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: /Beta Paper/ }));
    expect(onSelect).toHaveBeenCalledWith('beta');
  });
});

describe('row accessible name', () => {
  it('names each row exactly by its title even beside the row menu button', () => {
    render(
      <ManuscriptList
        entries={ENTRIES}
        activeId="alpha"
        onSelect={vi.fn()}
        onNew={vi.fn()}
        onRegister={vi.fn()}
        rowMenu={(entry) => (
          <button type="button" aria-label={`Manuscript actions for ${entry.title}`} />
        )}
      />,
    );

    expect(screen.getByRole('button', { name: 'Alpha Paper' }).getAttribute('aria-current')).toBe('page');
    expect(screen.getByRole('button', { name: 'gamma' })).toBeTruthy();
    expect(
      screen.getByRole('button', { name: 'Manuscript actions for Alpha Paper' }),
    ).toBeTruthy();
  });
});

describe('unregistered manuscripts', () => {
  it('shows a Not registered badge and registers via its button', () => {
    const { onRegister, onSelect } = renderList();

    expect(screen.getByText('Not registered')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Register' }));
    expect(onRegister).toHaveBeenCalledWith('gamma');
    expect(onSelect).not.toHaveBeenCalled();
  });

  it('offers no Register button for registered rows', () => {
    renderList();
    expect(screen.getAllByRole('button', { name: 'Register' })).toHaveLength(1);
  });
});

describe('new manuscript actions', () => {
  it('calls onNew from the heading Plus button and the bottom button', () => {
    const { onNew } = renderList();

    const buttons = screen.getAllByRole('button', { name: 'New manuscript' });
    expect(buttons).toHaveLength(2);
    for (const button of buttons) fireEvent.click(button);
    expect(onNew).toHaveBeenCalledTimes(2);
  });
});
