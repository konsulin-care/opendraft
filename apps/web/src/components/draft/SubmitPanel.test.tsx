// @vitest-environment jsdom
/** SubmitPanel tests: change list, submit labels and the no-changes state. */
import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { SubmitPanel } from './SubmitPanel';
import type { SubmitPanelProps } from './SubmitPanel';

const DRAFT = { owner: 'o', repo: 'r', login: 'me', branch: 'suggest/me/x', pushed: true };

function props(over: Partial<SubmitPanelProps> = {}): SubmitPanelProps {
  return {
    mode: 'send', changedPaths: [], checking: false, noChanges: false,
    onOpenFile: vi.fn(), onCancel: vi.fn(), form: { draft: DRAFT, onSubmit: vi.fn() }, ...over,
  };
}

describe('SubmitPanel', () => {
  it('renders a button per changed path that opens the file', () => {
    const onOpenFile = vi.fn();
    render(<SubmitPanel {...props({ onOpenFile, changedPaths: ['a.qmd', 'manuscripts/m/blocks/b.qmd'] })} />);
    fireEvent.click(screen.getByRole('button', { name: 'manuscripts/m/blocks/b.qmd' }));
    expect(screen.getByRole('button', { name: 'a.qmd' })).toBeInTheDocument();
    expect(onOpenFile).toHaveBeenCalledWith('manuscripts/m/blocks/b.qmd');
  });

  it('labels the submit button per mode', () => {
    const { unmount } = render(<SubmitPanel {...props()} />);
    expect(screen.getByRole('button', { name: 'Submit for review' })).toBeInTheDocument();
    unmount();
    render(<SubmitPanel {...props({ mode: 'update' })} />);
    expect(screen.getByRole('button', { name: 'Send update' })).toBeInTheDocument();
  });

  it('shows no changes and disables submit', async () => {
    render(<SubmitPanel {...props({ mode: 'update', noChanges: true })} />);
    expect(screen.getByText('No changes to submit')).toBeInTheDocument();
    expect(await screen.findByRole('button', { name: 'Send update' })).toBeDisabled();
  });
});
