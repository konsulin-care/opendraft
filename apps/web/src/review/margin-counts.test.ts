// @vitest-environment node
import { describe, it, expect } from 'vitest';
import { EditorState } from '@milkdown/kit/prose/state';
import { Schema } from '@milkdown/kit/prose/model';
import type { Decoration } from '@milkdown/kit/prose/view';
import { countOpenByParagraph } from './margin-counts';
import {
  createReviewPlugin,
  getReviewDecorations,
  THREAD_COUNT_CLASS,
} from './review-decorations';

const schema = new Schema({
  nodes: {
    doc: { content: 'block+' },
    paragraph: { group: 'block', content: 'inline*' },
    text: { group: 'inline' },
  },
});

const PARAGRAPHS = [
  { from: 1, to: 12 },
  { from: 13, to: 25 },
];

/** Read the arbitrary spec object stored on a widget decoration type. */
function specOf(decoration: Decoration): Record<string, unknown> {
  const withType = decoration as unknown as { type: { spec: Record<string, unknown> } };
  return withType.type.spec;
}

describe('countOpenByParagraph', () => {
  it('counts only open threads per paragraph', () => {
    const counts = countOpenByParagraph(
      [
        { from: 2, to: 5, state: 'open' },
        { from: 4, to: 7, state: 'open' },
        { from: 6, to: 9, state: 'resolved' },
        { from: 8, to: 10, state: 'accepted' },
        { from: 14, to: 18, state: 'open' },
        { from: 20, to: 22, state: 'rejected' },
      ],
      PARAGRAPHS,
    );

    expect(counts.get(0)).toBe(2);
    expect(counts.get(1)).toBe(1);
    expect(counts.size).toBe(2);
  });

  it('omits paragraphs without open threads and insertion points count', () => {
    const counts = countOpenByParagraph(
      [
        { from: 3, to: 3, state: 'open' },
        { from: 18, to: 18, state: 'resolved' },
      ],
      PARAGRAPHS,
    );

    expect(counts.get(0)).toBe(1);
    expect(counts.has(1)).toBe(false);
  });

  it('treats ranges without a state as open', () => {
    const counts = countOpenByParagraph([{ from: 2, to: 5 }], PARAGRAPHS);

    expect(counts.get(0)).toBe(1);
  });
});

describe('thread count widgets', () => {
  it('renders an od-thread-count widget with the count at the paragraph start', () => {
    const state = EditorState.create({
      doc: schema.nodes.doc.create(null, [
        schema.nodes.paragraph.create(null, [schema.text('Hello review')]),
        schema.nodes.paragraph.create(null, [schema.text('Second block')]),
      ]),
      plugins: [
        createReviewPlugin([], [
          { from: 1, count: 2 },
          { from: 13, count: 1 },
        ]),
      ],
    });

    const widgets = getReviewDecorations(state)
      .find()
      .filter((d) => d.from === d.to);

    expect(widgets.map((d) => d.from)).toEqual([1, 13]);
    expect(widgets.map((d) => specOf(d)['class'])).toEqual([
      THREAD_COUNT_CLASS,
      THREAD_COUNT_CLASS,
    ]);
    expect(widgets.map((d) => specOf(d)['text'])).toEqual(['2', '1']);
    expect(widgets[0]!.from).toBe(1);
  });
});
