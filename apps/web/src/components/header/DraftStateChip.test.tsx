// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from 'vitest';
import { fireEvent, render, renderHook, screen, within } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { DraftStateChip } from './DraftStateChip';
import type { HeaderStatus } from '../../hooks/draft-header-status';
import { setEditorMode, setEditorShowComments, useEditorMode } from '../../review/editor-mode';

/** Draft status fixture with an overridable attention flag. */
function status(attention = false, draftLabel = 'Draft'): HeaderStatus {
  return { draftLabel, attention };
}

beforeEach(() => {
  setEditorMode('editing');
  setEditorShowComments(true);
});

describe('DraftStateChip mode label', () => {
  it('shows only the Editing mode label with the pencil icon', () => {
    render(<DraftStateChip status={status()} saveStatus="saved" />);

    const chip = screen.getByTestId('draft-state');
    expect(chip.textContent).toBe('Editing');
    expect(chip.getAttribute('aria-haspopup')).toBe('menu');
    expect(chip.querySelector('.lucide-pencil-line')).not.toBeNull();
    expect(chip.querySelector('.lucide-message-square-diff')).toBeNull();
    expect(chip.textContent).not.toContain('Draft');
  });

  it('shows the Suggesting label with the diff icon in green', () => {
    setEditorMode('suggesting');
    render(<DraftStateChip status={status()} saveStatus="saved" />);

    const chip = screen.getByTestId('draft-state');
    expect(chip.textContent).toBe('Suggesting');
    expect(chip.querySelector('.lucide-message-square-diff')).not.toBeNull();
    expect(chip.className).toContain('text-green');
  });

  it('shows the Transcribing label while transcribing', () => {
    setEditorMode('transcribing');
    render(<DraftStateChip status={status()} saveStatus="saved" />);

    expect(screen.getByTestId('draft-state').textContent).toBe('Transcribing');
  });
});

describe('DraftStateChip menu', () => {
  it('offers Editing, Suggesting, Transcribing and Show comments plus the draft status', () => {
    render(<DraftStateChip status={status(false, 'Revision needed')} saveStatus="saved" />);

    fireEvent.click(screen.getByTestId('draft-state'));
    const menu = screen.getByRole('menu');
    expect(within(menu).getByRole('menuitem', { name: 'Editing' })).toBeDefined();
    expect(within(menu).getByRole('menuitem', { name: 'Suggesting' })).toBeDefined();
    expect(within(menu).getByRole('menuitem', { name: 'Transcribing' })).toBeDefined();
    const toggle = within(menu).getByRole('switch', { name: 'Show comments' });
    expect(toggle.getAttribute('aria-checked')).toBe('true');
    expect(within(menu).getByTestId('draft-state-status').textContent).toBe('Revision needed');
  });

  it('requests the transcribing mode from the menu', () => {
    const probe = renderHook(() => useEditorMode());
    render(<DraftStateChip status={status()} saveStatus="saved" />);

    fireEvent.click(screen.getByTestId('draft-state'));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Transcribing' }));

    expect(probe.result.current.mode).toBe('transcribing');
  });

  it('switches to suggesting and toggles comment visibility from the menu', () => {
    render(<DraftStateChip status={status()} saveStatus="saved" />);

    fireEvent.click(screen.getByTestId('draft-state'));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Suggesting' }));
    expect(screen.getByTestId('draft-state').textContent).toBe('Suggesting');

    fireEvent.click(screen.getByTestId('draft-state'));
    expect(screen.getByRole('switch', { name: 'Show comments' }).getAttribute('aria-checked')).toBe(
      'true',
    );
    fireEvent.click(screen.getByRole('switch', { name: 'Show comments' }));
    expect(screen.getByRole('switch', { name: 'Show comments' }).getAttribute('aria-checked')).toBe(
      'false',
    );
  });
});

describe('DraftStateChip attention dot', () => {
  it('shows an amber dot for attention states', () => {
    render(<DraftStateChip status={status(true, 'Revision needed')} saveStatus="saved" />);

    const dot = screen.getByTestId('draft-state-dot');
    expect(dot.className).toContain('amber');
    expect(dot.className).not.toContain('red');
  });

  it('shows a red dot on a save error', () => {
    render(<DraftStateChip status={status()} saveStatus="error" />);

    const dot = screen.getByTestId('draft-state-dot');
    expect(dot.className).toContain('red');
  });
});
