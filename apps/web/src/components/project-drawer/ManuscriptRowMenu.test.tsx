// @vitest-environment jsdom
import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { ManuscriptRowMenu } from './ManuscriptRowMenu';
import type { ManuscriptListEntry } from '../../project/manuscript-list';

/** A registered, unpublished manuscript row. */
const ENTRY: ManuscriptListEntry = {
  id: 'alpha',
  title: 'Alpha Paper',
  registered: true,
  published: false,
};

/** A published manuscript row whose Delete action is disabled. */
const PUBLISHED: ManuscriptListEntry = { ...ENTRY, published: true };

/**
 * Render the menu with spy handlers.
 *
 * @param entry - The manuscript row to act on.
 * @param onRename - Optional rename spy.
 * @param onDelete - Optional delete spy.
 * @returns The spies in use.
 */
function renderMenu(
  entry: ManuscriptListEntry = ENTRY,
  onRename = vi.fn<(id: string, name: string) => Promise<void>>(
    () => Promise.resolve(),
  ),
  onDelete = vi.fn<(id: string) => void>(),
) {
  render(<ManuscriptRowMenu entry={entry} onRename={onRename} onDelete={onDelete} />);
  return { onRename, onDelete };
}

/** Open the kebab menu by its accessible name. */
function openMenu(title = ENTRY.title): void {
  fireEvent.click(screen.getByRole('button', { name: `Manuscript actions for ${title}` }));
}

describe('ManuscriptRowMenu rename', () => {
  it('shows an edit field and saves the new name via onRename', async () => {
    const { onRename } = renderMenu();

    openMenu();
    fireEvent.click(screen.getByRole('menuitem', { name: 'Rename' }));

    const field = screen.getByRole('textbox', { name: 'Manuscript name' });
    fireEvent.change(field, { target: { value: 'Renamed Paper' } });
    fireEvent.keyDown(field, { key: 'Enter' });

    await waitFor(() => expect(onRename).toHaveBeenCalledWith('alpha', 'Renamed Paper'));
  });
});

describe('ManuscriptRowMenu delete', () => {
  it('calls onDelete with the id', () => {
    const { onDelete } = renderMenu();

    openMenu();
    fireEvent.click(screen.getByRole('menuitem', { name: 'Delete' }));

    expect(onDelete).toHaveBeenCalledWith('alpha');
  });

  it('disables Delete and does not call onDelete for a published entry', () => {
    const onDelete = vi.fn<(id: string) => void>();
    renderMenu(PUBLISHED, undefined, onDelete);

    openMenu(PUBLISHED.title);
    const deleteItem = screen.getByRole('menuitem', { name: 'Delete' });

    expect(deleteItem.getAttribute('aria-disabled')).toBe('true');
    expect(deleteItem.getAttribute('title')).toBe(
      'Published manuscripts cannot be deleted',
    );

    fireEvent.click(deleteItem);
    expect(onDelete).not.toHaveBeenCalled();
  });
});

describe('ManuscriptRowMenu closing', () => {
  it('closes on Escape and on an outside click', () => {
    renderMenu();

    openMenu();
    expect(screen.getByRole('menu')).toBeTruthy();
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(screen.queryByRole('menu')).toBeNull();

    openMenu();
    expect(screen.getByRole('menu')).toBeTruthy();
    fireEvent.mouseDown(document.body);
    expect(screen.queryByRole('menu')).toBeNull();
  });
});
