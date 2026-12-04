// @vitest-environment jsdom
/**
 * New manuscript dialog tests: title-only form, derived folder preview,
 * blank-title gating and error reporting when creation rejects.
 */
import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { NewManuscriptDialog } from './NewManuscriptDialog';

/** Type a title into the single dialog field. */
function typeTitle(value: string) {
  fireEvent.change(screen.getByRole('textbox', { name: 'Manuscript title' }), {
    target: { value },
  });
}

describe('NewManuscriptDialog', () => {
  it('previews the derived manuscript folder for the typed title', () => {
    render(
      <NewManuscriptDialog onCreate={vi.fn()} onClose={vi.fn()} />,
    );

    typeTitle('My Paper');

    expect(
      screen.getAllByRole('textbox', { name: 'Manuscript title' }),
    ).toHaveLength(1);
    expect(screen.getByText('manuscripts/my-paper')).toBeTruthy();
  });

  it('keeps Create disabled while the title is blank', () => {
    render(
      <NewManuscriptDialog onCreate={vi.fn()} onClose={vi.fn()} />,
    );

    const create = screen.getByRole('button', { name: 'Create' }) as HTMLButtonElement;
    expect(create.disabled).toBe(true);

    typeTitle('   ');
    expect(create.disabled).toBe(true);

    typeTitle('My Paper');
    expect(create.disabled).toBe(false);
  });

  it('submits the trimmed title and shows the rejection message in an alert', async () => {
    const onCreate = vi.fn().mockRejectedValue(new Error('Folder already exists'));
    const onClose = vi.fn();
    render(<NewManuscriptDialog onCreate={onCreate} onClose={onClose} />);

    typeTitle('  My Paper  ');
    fireEvent.click(screen.getByRole('button', { name: 'Create' }));

    const alert = await screen.findByRole('alert');
    expect(onCreate).toHaveBeenCalledWith('My Paper');
    expect(alert.textContent).toContain('Folder already exists');
    expect(onClose).not.toHaveBeenCalled();
    expect(screen.getByRole('dialog', { name: 'New manuscript' })).toBeTruthy();
  });
});
