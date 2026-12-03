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
  const onRename = overrides.onRename ?? vi.fn<(id: string, name: string) => Promise<void>>(async () => undefined);
  const onDelete = overrides.onDelete ?? vi.fn<(entry: ManuscriptListEntry) => void>();
  render(
    <ManuscriptList
      entries={ENTRIES}
      activeId="alpha"
      onSelect={onSelect}
      onNew={onNew}
      onRegister={onRegister}
      onRename={onRename}
      onDelete={onDelete}
    />,
  );
  return { onSelect, onNew, onRegister, onRename, onDelete };
}

describe('manuscript list rows', () => {
  it('renders one row per entry with title and id', () => {
    renderList();

    expect(screen.getByText('Alpha Paper')).toBeTruthy();
    expect(screen.getByText('alpha')).toBeTruthy();
    expect(screen.getByText('Beta Paper')).toBeTruthy();
    expect(screen.getAllByText('gamma')).toHaveLength(1);
  });

  it('marks the active row aria-current=page and calls onSelect on click', () => {
    const { onSelect } = renderList();

    const active = screen.getByRole('button', { name: 'Alpha Paper' });
    expect(active.getAttribute('aria-current')).toBe('page');
    expect(
      screen.getByRole('button', { name: 'Beta Paper' }).getAttribute('aria-current'),
    ).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: 'Beta Paper' }));
    expect(onSelect).toHaveBeenCalledWith('beta');
  });
});

describe('registered row actions', () => {
  it('names each row by its title and exposes trailing rename and delete buttons', () => {
    renderList();

    expect(screen.getByRole('button', { name: 'Alpha Paper' }).getAttribute('aria-current')).toBe('page');
    expect(screen.getByRole('button', { name: 'gamma' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Rename Alpha Paper' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Delete Alpha Paper' })).toBeTruthy();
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
  it('renders a single New manuscript button that calls onNew', () => {
    const { onNew } = renderList();

    const buttons = screen.getAllByRole('button', { name: 'New manuscript' });
    expect(buttons).toHaveLength(1);
    fireEvent.click(buttons[0]);
    expect(onNew).toHaveBeenCalledTimes(1);
  });
});
