// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, renderHook, waitFor } from '@testing-library/react';
import { clearDiffBase, setDiffBase, useEditorMode } from '../review/editor-mode';
import { useSubmitPanel } from './use-submit-panel';

beforeEach(clearDiffBase);

function setup(result: boolean | null) {
  let resolve: (v: boolean | null) => void = () => undefined;
  const recheck = vi.fn(() => new Promise<boolean | null>((r) => (resolve = r)));
  const showChanges = vi.fn(() => Promise.resolve());
  const hook = renderHook(() => ({
    panel: useSubmitPanel({ hasForkBase: true, showingChanges: false, showChanges, recheck, changedPaths: ['a'] }),
    editor: useEditorMode(),
  }));
  return { hook, recheck, showChanges, finish: () => resolve(result) };
}

describe('useSubmitPanel', () => {
  it('open loads the diff and runs a full recheck while checking', async () => {
    const s = setup(true);
    act(() => s.hook.result.current.panel.open('send'));
    expect(s.showChanges).toHaveBeenCalled();
    expect(s.recheck).toHaveBeenCalledWith({ full: true });
    expect(s.hook.result.current.panel.checking).toBe(true);
    expect(s.hook.result.current.panel.mode).toBe('send');
    await act(async () => s.finish());
    await waitFor(() => expect(s.hook.result.current.panel.checking).toBe(false));
    expect(s.hook.result.current.panel.noChanges).toBe(false);
  });

  it('noChanges is true when recheck resolves false', async () => {
    const s = setup(false);
    act(() => s.hook.result.current.panel.open('update'));
    await act(async () => s.finish());
    await waitFor(() => expect(s.hook.result.current.panel.noChanges).toBe(true));
  });

  it('close clears the diff base and mode', async () => {
    const s = setup(true);
    act(() => s.hook.result.current.panel.open('send'));
    await act(async () => s.finish());
    act(() => setDiffBase(new Map([['x', 'y']])));
    act(() => s.hook.result.current.panel.close());
    expect(s.hook.result.current.panel.mode).toBeNull();
    expect(s.hook.result.current.editor.diffBase).toBeNull();
  });
});
