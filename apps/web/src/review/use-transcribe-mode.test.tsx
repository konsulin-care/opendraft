// @vitest-environment jsdom
/**
 * useTranscribeMode tests: the source dialog opens when transcribing starts
 * without a staged source, cancelling returns to the previous mode, and a
 * source restored with the draft puts the writer back into transcribing.
 */
import { describe, expect, it, vi } from 'vitest';
import { act, renderHook } from '@testing-library/react';

import { useTranscribeMode } from './use-transcribe-mode';
import { registerModeGuard, setEditorMode } from './editor-mode';

/** Props of the hook under test. */
interface Props {
  from?: string;
  onStage: (from: string | undefined) => void;
}

/** Render the hook with the given staged source. */
function mount(initialProps: Props) {
  return renderHook((props: Props) => useTranscribeMode(props), { initialProps });
}

describe('useTranscribeMode dialog', () => {
  it('opens the naming dialog when transcribing starts without a staged source', async () => {
    registerModeGuard(null);
    setEditorMode('editing');
    const onStage = vi.fn();
    const { result } = mount({ onStage });

    expect(result.current.dialogOpen).toBe(false);

    await act(async () => setEditorMode('transcribing'));

    expect(result.current.dialogOpen).toBe(true);
  });

  it('returns to the previous mode when the dialog is cancelled', async () => {
    registerModeGuard(null);
    setEditorMode('suggesting');
    const onStage = vi.fn();
    const { result } = mount({ onStage });

    await act(async () => setEditorMode('transcribing'));
    expect(result.current.dialogOpen).toBe(true);

    await act(async () => result.current.cancel());

    expect(result.current.dialogOpen).toBe(false);
    expect(result.current.mode).toBe('suggesting');
    expect(onStage).not.toHaveBeenCalled();
  });
});

describe('useTranscribeMode restore', () => {
  it('enters transcribing when a staged source is present at mount', async () => {
    registerModeGuard(null);
    setEditorMode('editing');

    const { result } = mount({ from: 'Prof. Siti', onStage: vi.fn() });

    expect(result.current.mode).toBe('transcribing');
    expect(result.current.dialogOpen).toBe(false);
  });
});
