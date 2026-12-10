// @vitest-environment jsdom
/**
 * TranscribeDialog tests: the explanation of transcription, the required
 * source name and the confirm and cancel outcomes.
 */
import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';

import { TranscribeDialog } from './TranscribeDialog';

/** Render the dialog and return nothing. */
function open(overrides: Partial<Parameters<typeof TranscribeDialog>[0]> = {}): void {
  render(
    <TranscribeDialog
      onConfirm={overrides.onConfirm ?? vi.fn()}
      onCancel={overrides.onCancel ?? vi.fn()}
      {...(overrides.from !== undefined ? { from: overrides.from } : {})}
    />,
  );
}

describe('TranscribeDialog content', () => {
  it('states what transcribing means and asks who the feedback is from', () => {
    open();

    expect(screen.getByRole('dialog', { name: 'Transcribing feedback' })).toBeInTheDocument();
    expect(screen.getByText(/on behalf of someone without a GitHub account/)).toBeInTheDocument();
    expect(screen.getByText(/attributed to them/)).toBeInTheDocument();
    expect(screen.getByLabelText('Feedback from')).toBeInTheDocument();
  });
});

describe('TranscribeDialog confirm', () => {
  it('reports the trimmed name to the caller', () => {
    const onConfirm = vi.fn();
    open({ onConfirm });

    fireEvent.change(screen.getByLabelText('Feedback from'), {
      target: { value: '  Prof. Siti Rahayu  ' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Start transcribing' }));

    expect(onConfirm).toHaveBeenCalledWith('Prof. Siti Rahayu');
  });

  it('disables confirming while the name is blank and cancels without confirming', () => {
    const onConfirm = vi.fn();
    const onCancel = vi.fn();
    open({ onConfirm, onCancel });

    const confirm = screen.getByRole('button', { name: 'Start transcribing' });
    expect(confirm).toBeDisabled();

    fireEvent.change(screen.getByLabelText('Feedback from'), { target: { value: '   ' } });
    expect(confirm).toBeDisabled();

    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));

    expect(onCancel).toHaveBeenCalledTimes(1);
    expect(onConfirm).not.toHaveBeenCalled();
  });
});
