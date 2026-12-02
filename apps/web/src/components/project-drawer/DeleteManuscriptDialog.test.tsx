// @vitest-environment jsdom
import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { DeleteManuscriptDialog } from './DeleteManuscriptDialog';
import type { DeleteManuscriptDialogProps } from './DeleteManuscriptDialog';

/** Manuscript the dialog deletes; its exact id unlocks the confirm action. */
const MANUSCRIPT = { id: 'my-paper', title: 'My Paper' };

/**
 * Render the dialog with spy handlers.
 *
 * @param overrides - Replace either handler with a known spy.
 * @returns The onConfirm and onCancel spies in use.
 */
function renderDialog(overrides: Partial<DeleteManuscriptDialogProps> = {}) {
  const onConfirm = overrides.onConfirm ?? vi.fn<(id: string) => void>();
  const onCancel = overrides.onCancel ?? vi.fn();
  render(
    <DeleteManuscriptDialog
      manuscript={MANUSCRIPT}
      onConfirm={onConfirm}
      onCancel={onCancel}
    />,
  );
  return { onConfirm, onCancel };
}

/**
 * Type into the confirmation input.
 *
 * @param value - Text to set on the input.
 */
function type(value: string) {
  fireEvent.change(screen.getByLabelText('Confirm manuscript id'), {
    target: { value },
  });
}

describe('delete manuscript dialog confirmation', () => {
  it('names the manuscript and keeps Delete disabled until the id is typed', () => {
    renderDialog();
    expect(screen.getByRole('dialog', { name: 'Delete manuscript' })).toBeTruthy();
    expect(screen.getByText(MANUSCRIPT.title)).toBeTruthy();
    expect(screen.getByText(new RegExp(`manuscripts/${MANUSCRIPT.id}/`))).toBeTruthy();

    const confirm = screen.getByRole('button', {
      name: 'Delete manuscript',
    }) as HTMLButtonElement;

    expect(confirm.disabled).toBe(true);
    type('My Paper');
    expect(confirm.disabled).toBe(true);
    type(`${MANUSCRIPT.id} `);
    expect(confirm.disabled).toBe(true);
    type(MANUSCRIPT.id);
    expect(confirm.disabled).toBe(false);
  });

  it('calls onConfirm once with the manuscript id after a match', () => {
    const { onConfirm } = renderDialog();

    type(MANUSCRIPT.id);
    fireEvent.click(screen.getByRole('button', { name: 'Delete manuscript' }));
    expect(onConfirm).toHaveBeenCalledTimes(1);
    expect(onConfirm).toHaveBeenCalledWith(MANUSCRIPT.id);
  });

  it('calls onCancel without calling onConfirm', () => {
    const { onConfirm, onCancel } = renderDialog();

    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(onCancel).toHaveBeenCalledTimes(1);
    expect(onConfirm).not.toHaveBeenCalled();
  });
});
