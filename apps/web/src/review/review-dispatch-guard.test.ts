// @vitest-environment jsdom
/**
 * Review dispatch guard tests: the review meta helpers must stop at an editor
 * that is tearing down, because Milkdown has already removed `editorState`
 * while the view still reports `isDestroyed === false`.
 */
import { describe, expect, it } from 'vitest';
import { EditorStatus } from '@milkdown/kit/core';
import type { EditorView } from '@milkdown/kit/prose/view';
import { trackEditorView } from '../block-editor/editor-liveness';
import {
  setActiveThread,
  setReviewRanges,
  setSuggestions,
  setThreadCounts,
} from './review-decorations';

/** Mutable stand-in for a Milkdown editor, exposing only its status. */
interface StubEditor {
  status: EditorStatus;
}

/** One recorded dispatch with the plugin key of its meta transaction. */
interface Recorded {
  keys: unknown[];
  dispatched: unknown[];
}

/** Fake view that records every meta transaction instead of applying it. */
function fakeView(): { view: EditorView; recorded: Recorded } {
  const recorded: Recorded = { keys: [], dispatched: [] };
  const tr = {
    setMeta(key: unknown) {
      recorded.keys.push(key);
      return tr;
    },
  };
  const view = {
    isDestroyed: false,
    state: { tr },
    dispatch: (transaction: unknown) => recorded.dispatched.push(transaction),
  };
  return { view: view as unknown as EditorView, recorded };
}

/** Mutable editor stub a test can flip to a teardown status. */
function stubEditor(status: EditorStatus = EditorStatus.Created): StubEditor {
  return { status };
}

/** Apply every review meta helper to one view. */
function applyAll(view: EditorView): void {
  setReviewRanges(view, []);
  setThreadCounts(view, []);
  setSuggestions(view, []);
  setActiveThread(view, null);
}

describe('review dispatch guard', () => {
  it('skips every review meta dispatch while the editor tears down', () => {
    const { view, recorded } = fakeView();
    trackEditorView(view, stubEditor(EditorStatus.OnDestroy));

    applyAll(view);

    expect(view.isDestroyed).toBe(false);
    expect(recorded.dispatched).toHaveLength(0);
  });

  it('dispatches one meta transaction per helper for a live editor', () => {
    const { view, recorded } = fakeView();
    trackEditorView(view, stubEditor());

    applyAll(view);

    expect(recorded.dispatched).toHaveLength(4);
    expect(new Set(recorded.keys).size).toBe(1);
  });
});
