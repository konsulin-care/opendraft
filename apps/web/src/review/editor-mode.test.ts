import { act, renderHook } from '@testing-library/react';
import { beforeEach, describe, expect, it } from 'vitest';

import { defaultMode, setEditorMode, setEditorShowComments, useEditorMode } from './editor-mode';

describe('defaultMode', () => {
  it('returns suggesting for a reader without push access', () => {
    expect(defaultMode({ surface: 'reader', canPush: false })).toBe('suggesting');
  });

  it('returns commenting for a reader with push access', () => {
    expect(defaultMode({ surface: 'reader', canPush: true })).toBe('commenting');
  });

  it('returns editing for the editor', () => {
    expect(defaultMode({ surface: 'editor', canPush: true })).toBe('editing');
  });
});

describe('useEditorMode', () => {
  beforeEach(() => {
    setEditorMode('editing');
    setEditorShowComments(true);
  });

  it('flips editing and suggesting and shows the new mode to every subscriber', () => {
    const first = renderHook(() => useEditorMode());
    const second = renderHook(() => useEditorMode());

    expect(first.result.current.mode).toBe('editing');
    expect(second.result.current.mode).toBe('editing');

    act(() => {
      first.result.current.toggleMode();
    });

    expect(first.result.current.mode).toBe('suggesting');
    expect(second.result.current.mode).toBe('suggesting');

    act(() => {
      second.result.current.toggleMode();
    });

    expect(first.result.current.mode).toBe('editing');
    expect(second.result.current.mode).toBe('editing');
  });

  it('defaults showComments to true and shares setShowComments(false)', () => {
    const first = renderHook(() => useEditorMode());
    const second = renderHook(() => useEditorMode());

    expect(first.result.current.showComments).toBe(true);
    expect(second.result.current.showComments).toBe(true);

    act(() => {
      first.result.current.setShowComments(false);
    });

    expect(first.result.current.showComments).toBe(false);
    expect(second.result.current.showComments).toBe(false);
  });
});
