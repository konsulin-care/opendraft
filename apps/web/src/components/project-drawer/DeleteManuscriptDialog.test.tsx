// @vitest-environment jsdom
import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { DeleteManuscriptDialog } from './DeleteManuscriptDialog';
import type { DeleteManuscriptDialogProps } from './DeleteManuscriptDialog';

/** Manuscript the dialog deletes. */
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

describe('delete manuscript dialog confirmation', () => {
  it('names the manuscript and explains what is removed without a textbox', () => {
    renderDialog();
    expect(screen.getByRole('dialog', { name: 'Delete manuscript' })).toBeTruthy();
    expect(screen.getByText(MANUSCRIPT.title)).toBeTruthy();
    expect(screen.getByText(/manuscripts\/my-paper\//)).toBeTruthy();
    expect(screen.getByText(/opendraft\.yml/)).toBeTruthy();
    expect(screen.queryAllByRole('textbox')).toHaveLength(0);
  });

  it('calls onConfirm once with the manuscript id', () => {
    const { onConfirm } = renderDialog();

    fireEvent.click(screen.getByRole('button', { name: 'Delete' }));
    expect(onConfirm).toHaveBeenCalledTimes(1);
    expect(onConfirm).toHaveBeenCalledWith(MANUSCRIPT.id);
  });

  it('calls onCancel without calling onConfirm', () => {
    const { onConfirm, onCancel } = renderDialog();

    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(onCancel).toHaveBeenCalledTimes(1);
    expect(onConfirm).not.toHaveBeenCalled();
  });

  it('cancels on Escape', () => {
    const { onConfirm, onCancel } = renderDialog();

    fireEvent.keyDown(document, { key: 'Escape' });
    expect(onCancel).toHaveBeenCalledTimes(1);
    expect(onConfirm).not.toHaveBeenCalled();
  });

  it('cancels on a backdrop click', () => {
    const { onConfirm, onCancel } = renderDialog();

    fireEvent.click(screen.getByTestId('delete-manuscript-dialog-backdrop'));
    expect(onCancel).toHaveBeenCalledTimes(1);
    expect(onConfirm).not.toHaveBeenCalled();
  });
});
