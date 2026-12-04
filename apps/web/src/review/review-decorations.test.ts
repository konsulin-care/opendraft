// @vitest-environment node
import { describe, it, expect } from 'vitest';
import { EditorState } from '@milkdown/kit/prose/state';
import { Schema } from '@milkdown/kit/prose/model';
import type { Decoration, EditorView } from '@milkdown/kit/prose/view';
import {
  buildReviewDecorations,
  createReviewPlugin,
  getReviewDecorations,
  getReviewRanges,
  reviewPluginKey,
  setReviewRanges,
  THREAD_CLASS,
  OUTDATED_CLASS,
} from './review-decorations';
import type { ReviewRange } from './review-decorations';

const schema = new Schema({
  nodes: {
    doc: { content: 'block+' },
    paragraph: { group: 'block', content: 'inline*' },
    text: { group: 'inline' },
  },
});

function createState(ranges: ReviewRange[] = []) {
  const doc = schema.nodes.doc.create(null, [
    schema.nodes.paragraph.create(null, [schema.text('Hello review world')]),
  ]);
  return EditorState.create({ doc, plugins: [createReviewPlugin(ranges)] });
}

function dispatchRanges(state: EditorState, ranges: ReviewRange[]): EditorState {
  const tr = state.tr.setMeta(reviewPluginKey, { type: 'SET_REVIEW_RANGES', ranges });
  return state.apply(tr);
}

/** Collect every inline decoration, in document order. */
function collectDecorations(state: EditorState): Decoration[] {
  return getReviewDecorations(state).find();
}

/** Read the attributes carried by an inline decoration type. */
function attrsOf(decoration: Decoration): Record<string, string> {
  const withType = decoration as unknown as { type: { attrs: Record<string, string> } };
  return withType.type.attrs;
}

describe('review decoration rendering', () => {
  it('adds an inline decoration with thread class and id for each range', () => {
    const decorations = collectDecorations(
      createState([
        { threadId: 't-1', from: 1, to: 6, outdated: false },
        { threadId: 't-2', from: 7, to: 13, outdated: false },
      ]),
    );

    expect(decorations).toHaveLength(2);
    expect(decorations.map((d) => d.from)).toEqual([1, 7]);
    expect(decorations.map((d) => d.to)).toEqual([6, 13]);
    expect(decorations.map((d) => attrsOf(d)['class'])).toEqual([THREAD_CLASS, THREAD_CLASS]);
    expect(attrsOf(decorations[0]!)['data-thread-id']).toBe('t-1');
    expect(attrsOf(decorations[1]!)['data-thread-id']).toBe('t-2');
  });

  it('marks outdated ranges with the outdated class', () => {
    const decorations = collectDecorations(
      createState([
        { threadId: 't-1', from: 1, to: 6, outdated: true },
        { threadId: 't-2', from: 7, to: 13, outdated: false },
      ]),
    );

    const classes = decorations.map((d) => attrsOf(d)['class']);
    expect(classes[0]).toContain(THREAD_CLASS);
    expect(classes[0]).toContain(OUTDATED_CLASS);
    expect(classes[1]).toBe(THREAD_CLASS);
    expect(classes[1]).not.toContain(OUTDATED_CLASS);
  });
});

describe('review decoration updates', () => {
  it('updates decorations through the meta transaction without touching the document', () => {
    const state = createState([{ threadId: 't-1', from: 1, to: 6, outdated: false }]);
    const before = state.doc.toJSON();

    const next = dispatchRanges(state, [
      { threadId: 't-9', from: 7, to: 13, outdated: true },
    ]);

    expect(next.doc.toJSON()).toEqual(before);
    expect(getReviewRanges(next)).toEqual([
      { threadId: 't-9', from: 7, to: 13, outdated: true },
    ]);
    const decorations = collectDecorations(next);
    expect(decorations).toHaveLength(1);
    expect(attrsOf(decorations[0]!)['data-thread-id']).toBe('t-9');
    expect(attrsOf(decorations[0]!)['class']).toContain(OUTDATED_CLASS);
    expect(decorations[0]!.from).toBe(7);
  });

  it('setReviewRanges dispatches the meta transaction on the view', () => {
    const state = createState();
    let dispatched = state;
    const view = {
      state,
      isDestroyed: false,
      dispatch(tr: typeof state.tr) {
        dispatched = dispatched.apply(tr);
      },
    } as unknown as EditorView;

    setReviewRanges(view, [{ threadId: 't-3', from: 1, to: 6, outdated: false }]);

    expect(view.state).toBe(state);
    expect(collectDecorations(dispatched)).toHaveLength(1);
    expect(attrsOf(collectDecorations(dispatched)[0]!)['data-thread-id']).toBe('t-3');
    expect(dispatched.doc.toJSON()).toEqual(state.doc.toJSON());
  });
});

describe('review decoration edge cases', () => {
  it('skips ranges outside the document and collapsed ranges', () => {
    const state = createState();
    const decorations = buildReviewDecorations(state.doc, [
      { threadId: 'empty', from: 5, to: 5, outdated: false },
      { threadId: 'far', from: 100, to: 120, outdated: false },
      { threadId: 'ok', from: 1, to: 4, outdated: false },
    ]).find();

    expect(decorations.map((d) => attrsOf(d)['data-thread-id'])).toEqual(['ok']);
  });
});
