// @vitest-environment jsdom
import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { ManuscriptRow } from './ManuscriptRow';
import type { ManuscriptListEntry } from '../../project/manuscript-list';

interface Harness {
  onSelect: ReturnType<typeof vi.fn>;
  onRename: ReturnType<typeof vi.fn>;
  onDelete: ReturnType<typeof vi.fn>;
}

/**
 * Render one row with spy handlers.
 *
 * @param entry - The manuscript entry to render.
 * @param active - Whether the row is the active manuscript.
 * @returns The spy handlers in use.
 */
function renderRow(
  entry: ManuscriptListEntry = {
    id: 'alpha',
    title: 'Alpha Paper',
    registered: true,
    published: false,
  },
  active = false,
): Harness {
  const onSelect = vi.fn<(id: string) => void>();
  const onRename = vi.fn<(id: string, name: string) => Promise<void>>(async () => undefined);
  const onDelete = vi.fn<(entry: ManuscriptListEntry) => void>();
  render(
    <ManuscriptRow
      entry={entry}
      active={active}
      onSelect={onSelect}
      onRename={onRename}
      onDelete={onDelete}
    />,
  );
  return { onSelect, onRename, onDelete };
}

describe('manuscript row selection', () => {
  it('calls onSelect with the id when the title button is clicked', () => {
    const { onSelect } = renderRow();
    fireEvent.click(screen.getByRole('button', { name: 'Alpha Paper' }));
    expect(onSelect).toHaveBeenCalledWith('alpha');
  });

  it('marks the active row aria-current=page', () => {
    renderRow(undefined, true);
    expect(
      screen.getByRole('button', { name: 'Alpha Paper' }).getAttribute('aria-current'),
    ).toBe('page');
  });

  it('starts renaming on double-click and renames on Enter', async () => {
    const { onRename } = renderRow();
    fireEvent.doubleClick(screen.getByRole('button', { name: 'Alpha Paper' }));
    const input = screen.getByRole('textbox', {
      name: 'Manuscript name',
    }) as HTMLInputElement;
    expect(document.activeElement).toBe(input);
    fireEvent.change(input, { target: { value: 'Renamed Paper' } });
    fireEvent.keyDown(input, { key: 'Enter' });
    await waitFor(() => expect(onRename).toHaveBeenCalledWith('alpha', 'Renamed Paper'));
  });
});

describe('manuscript row actions', () => {
  it('starts renaming from the Rename button and calls onRename on Enter', async () => {
    const { onRename } = renderRow();
    fireEvent.click(screen.getByRole('button', { name: 'Rename Alpha Paper' }));
    const input = screen.getByRole('textbox', {
      name: 'Manuscript name',
    }) as HTMLInputElement;
    expect(document.activeElement).toBe(input);
    fireEvent.change(input, { target: { value: 'New Name' } });
    fireEvent.keyDown(input, { key: 'Enter' });
    await waitFor(() => expect(onRename).toHaveBeenCalledWith('alpha', 'New Name'));
  });

  it('calls onDelete with the entry for a deletable manuscript', () => {
    const entry: ManuscriptListEntry = {
      id: 'alpha',
      title: 'Alpha Paper',
      registered: true,
      published: false,
    };
    const { onDelete } = renderRow(entry);
    fireEvent.click(screen.getByRole('button', { name: 'Delete Alpha Paper' }));
    expect(onDelete).toHaveBeenCalledWith(entry);
  });

  it('disables delete for a published manuscript', () => {
    const { onDelete } = renderRow({
      id: 'beta',
      title: 'Beta Paper',
      registered: true,
      published: true,
    });
    const button = screen.getByRole('button', { name: 'Delete Beta Paper' });
    expect(button.getAttribute('aria-disabled')).toBe('true');
    expect(button.getAttribute('title')).toBe('Published manuscripts cannot be deleted');
    fireEvent.click(button);
    expect(onDelete).not.toHaveBeenCalled();
  });
});

describe('manuscript row presentation', () => {
  it('reveals the actions on hover, focus and coarse pointers', () => {
    renderRow();
    const actions = screen
      .getByRole('button', { name: 'Rename Alpha Paper' })
      .closest('div');
    const className = actions?.getAttribute('class') ?? '';
    expect(className).toMatch(/opacity-0/);
    expect(className).toMatch(/group-hover:opacity-100/);
    expect(className).toMatch(/group-focus-within:opacity-100/);
    expect(className).toMatch(/pointer-coarse:opacity-100/);
  });

  it('highlights the active row without a border', () => {
    renderRow(undefined, true);
    const row = screen.getByRole('button', { name: 'Alpha Paper' }).closest('div');
    const className = row?.getAttribute('class') ?? '';
    expect(className).toMatch(/bg-secondary/);
    expect(className).not.toMatch(/border-l/);
  });

  it('hides the id subtitle when it equals the title', () => {
    renderRow({ id: 'gamma', title: 'gamma', registered: true, published: false });
    expect(screen.getByText('gamma')).toBeTruthy();
    expect(screen.queryByText('gamma', { selector: '.text-xs' })).toBeNull();
  });

  it('shows the id subtitle when it differs from the title', () => {
    renderRow();
    expect(screen.getByText('alpha')).toBeTruthy();
  });
});
