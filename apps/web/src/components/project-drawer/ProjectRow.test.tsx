// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { ProjectRow } from './ProjectRow';

/**
 * Render the project row with a fresh rename spy.
 *
 * @returns The rename spy passed to the row.
 */
function renderRow(): { onRename: ReturnType<typeof vi.fn<(name: string) => void>> } {
  const onRename = vi.fn<(name: string) => void>();
  render(<ProjectRow name="Newer Paper" open={false} onToggle={vi.fn()} onRename={onRename} />);
  return { onRename };
}
describe('ProjectRow trigger', () => {
  it('puts the chevron before the truncated marquee name inside a hover row', () => {
    renderRow();
    const trigger = screen.getByRole('button', { name: 'Newer Paper' });
    const children = Array.from(trigger.children);
    expect(children[0]?.tagName.toLowerCase()).toBe('svg');
    const nameSpan = trigger.querySelector('span') as HTMLElement;
    expect(children[1]).toBe(nameSpan);
    expect(nameSpan.className).toContain('truncate');
    expect(nameSpan.getAttribute('title')).toBe('Newer Paper');

    const row = trigger.parentElement as HTMLElement;
    expect(row.className).toContain('group');
    expect(row.className).toContain('hover:bg-hover');
    expect(row.className).toContain('min-w-0');
  });

  it('hides the rename action until the row is hovered or contains focus', () => {
    renderRow();
    const rename = screen.getByRole('button', { name: 'Rename project' });
    const actions = rename.parentElement as HTMLElement;
    expect(actions.className).toContain('opacity-0');
    expect(actions.className).toContain('group-hover:opacity-100');
    expect(actions.className).toContain('group-focus-within:opacity-100');
  });
});

describe('ProjectRow delete', () => {
  it('keeps the delete action in the hover group beside rename and calls onDelete', () => {
    const onDelete = vi.fn<() => void>();
    render(
      <ProjectRow
        name="Newer Paper"
        open={false}
        onToggle={vi.fn()}
        onRename={vi.fn()}
        onDelete={onDelete}
      />,
    );

    const remove = screen.getByRole('button', { name: 'Delete project' });
    const rename = screen.getByRole('button', { name: 'Rename project' });
    expect(remove.parentElement).toBe(rename.parentElement);
    expect((remove.parentElement as HTMLElement).className).toContain('group-hover:opacity-100');

    fireEvent.click(remove);

    expect(onDelete).toHaveBeenCalledTimes(1);
  });
});

describe('ProjectRow rename', () => {
  it('opens a prefilled field from the rename action and commits the trimmed name', async () => {
    const { onRename } = renderRow();

    fireEvent.click(screen.getByRole('button', { name: 'Rename project' }));

    const field = screen.getByRole('textbox', { name: 'Project name' }) as HTMLInputElement;
    expect(field.value).toBe('Newer Paper');
    fireEvent.change(field, { target: { value: '  Renamed Paper  ' } });
    fireEvent.keyDown(field, { key: 'Enter' });

    await waitFor(() => expect(onRename).toHaveBeenCalledWith('Renamed Paper'));
  });

  it('opens the inline field when the name is double-clicked', () => {
    renderRow();

    fireEvent.doubleClick(screen.getByRole('button', { name: 'Newer Paper' }));

    expect(screen.getByRole('textbox', { name: 'Project name' })).toBeDefined();
  });
});
