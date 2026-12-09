import { act, renderHook } from '@testing-library/react';
import { beforeEach, describe, expect, it } from 'vitest';

import {
  clearDiffBase,
  defaultMode,
  enterReaderMode,
  setEditorMode,
  setEditorShowComments,
  useEditorMode,
} from './editor-mode';

describe('defaultMode', () => {
  it('returns reading for a reader without push access', () => {
    expect(defaultMode({ surface: 'reader', canPush: false })).toBe('reading');
  });

  it('returns reading for a reader with push access', () => {
    expect(defaultMode({ surface: 'reader', canPush: true })).toBe('reading');
  });

  it('returns editing for the editor', () => {
    expect(defaultMode({ surface: 'editor', canPush: true })).toBe('editing');
  });
});

describe('enterReaderMode', () => {
  beforeEach(() => {
    setEditorMode('editing');
    setEditorShowComments(true);
  });

  it('sets reading mode and turns comments back on after they were hidden', () => {
    const { result } = renderHook(() => useEditorMode());

    act(() => {
      result.current.setShowComments(false);
    });

    expect(result.current.mode).toBe('editing');
    expect(result.current.showComments).toBe(false);

    act(() => {
      enterReaderMode();
    });

    expect(result.current.mode).toBe('reading');
    expect(result.current.showComments).toBe(true);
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

describe('diff base', () => {
  beforeEach(clearDiffBase);

  it('publishes base texts to all subscribers and clearDiffBase removes them', () => {
    const first = renderHook(() => useEditorMode());
    const second = renderHook(() => useEditorMode());

    expect(first.result.current.diffBase).toBeNull();
    expect(second.result.current.diffBase).toBeNull();

    act(() => {
      first.result.current.setDiffBase(new Map([['blocks/methods.qmd', '# Methods\nBase text.']]));
    });

    expect(first.result.current.diffBase?.get('blocks/methods.qmd')).toBe('# Methods\nBase text.');
    expect(second.result.current.diffBase?.get('blocks/methods.qmd')).toBe('# Methods\nBase text.');

    act(() => {
      second.result.current.clearDiffBase();
    });

    expect(first.result.current.diffBase).toBeNull();
    expect(second.result.current.diffBase).toBeNull();
  });
});
