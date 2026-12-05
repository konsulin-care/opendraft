// @vitest-environment node
import { describe, it, expect } from 'vitest';
import { EditorState } from '@milkdown/kit/prose/state';
import { Schema } from '@milkdown/kit/prose/model';
import type { Decoration, EditorView } from '@milkdown/kit/prose/view';
import {
  buildReviewDecorations,
  createReviewPlugin,
  depthClass,
  getActiveThread,
  getReviewDecorations,
  getReviewRanges,
  reviewPluginKey,
  setActiveThread,
  setReviewRanges,
  ACTIVE_CLASS,
  CARET_CLASS,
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

/** Read the arbitrary spec object stored on a widget decoration type. */
function specOf(decoration: Decoration): Record<string, unknown> {
  const withType = decoration as unknown as { type: { spec: Record<string, unknown> } };
  return withType.type.spec;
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
  it('skips ranges outside the document and renders collapsed ranges as carets', () => {
    const state = createState();
    const decorations = buildReviewDecorations(state.doc, [
      { threadId: 'empty', from: 5, to: 5, outdated: false },
      { threadId: 'far', from: 100, to: 120, outdated: false },
      { threadId: 'ok', from: 1, to: 4, outdated: false },
    ]).find();

    const inline = decorations.filter((d) => d.from !== d.to);
    const widgets = decorations.filter((d) => d.from === d.to);
    expect(inline.map((d) => attrsOf(d)['data-thread-id'])).toEqual(['ok']);
    expect(widgets.map((d) => specOf(d)['data-thread-id'])).toEqual(['empty']);
  });
});

describe('focused thread', () => {
  it('gives the focused range od-thread--active while others keep od-thread', () => {
    const decorations = collectDecorations(
      createState([
        { threadId: 't-1', from: 1, to: 6, outdated: false, active: true },
        { threadId: 't-2', from: 7, to: 13, outdated: false },
      ]),
    );

    const classes = decorations.map((d) => attrsOf(d)['class']);
    expect(classes[0]).toContain(ACTIVE_CLASS);
    expect(classes[1]).toBe(THREAD_CLASS);
    expect(classes[1]).not.toContain(ACTIVE_CLASS);
  });

  it('focuses a thread by id through the setActiveThread meta transaction', () => {
    const state = createState([
      { threadId: 't-1', from: 1, to: 6, outdated: false },
      { threadId: 't-2', from: 7, to: 13, outdated: false },
    ]);
    let dispatched = state;
    const view = {
      state,
      isDestroyed: false,
      dispatch(tr: typeof state.tr) {
        dispatched = dispatched.apply(tr);
      },
    } as unknown as EditorView;

    setActiveThread(view, 't-2');

    expect(getActiveThread(dispatched)).toBe('t-2');
    const classes = collectDecorations(dispatched).map((d) => attrsOf(d)['class']);
    expect(classes[0]).toBe(THREAD_CLASS);
    expect(classes[1]).toContain(ACTIVE_CLASS);
    expect(dispatched.doc.toJSON()).toEqual(state.doc.toJSON());
  });
});

describe('zero-length and overlapping ranges', () => {
  it('renders an od-thread-caret widget for a zero-length range', () => {
    const decorations = collectDecorations(
      createState([{ threadId: 'point', from: 5, to: 5, outdated: false }]),
    );

    expect(decorations).toHaveLength(1);
    expect(decorations[0]!.from).toBe(5);
    expect(specOf(decorations[0]!)['class']).toContain(CARET_CLASS);
    expect(specOf(decorations[0]!)['data-thread-id']).toBe('point');
  });

  it('adds od-thread--depth-N to overlapping ranges, capped at 3', () => {
    const decorations = collectDecorations(
      createState([
        { threadId: 'a', from: 1, to: 8, outdated: false },
        { threadId: 'b', from: 4, to: 12, outdated: false },
        { threadId: 'c', from: 6, to: 15, outdated: false },
        { threadId: 'd', from: 7, to: 18, outdated: false },
      ]),
    );

    const classes = decorations.map((d) => attrsOf(d)['class']);
    expect(classes[0]).toBe(THREAD_CLASS);
    expect(classes[1]).toContain(depthClass(2));
    expect(classes[2]).toContain(depthClass(3));
    expect(classes[3]).toContain(depthClass(3));
    expect(classes[3]).not.toContain('od-thread--depth-4');
    expect(depthClass(9)).toBe('od-thread--depth-3');
  });
});
