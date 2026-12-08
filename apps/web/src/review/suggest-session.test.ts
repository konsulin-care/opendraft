// @vitest-environment jsdom
/**
 * Suggesting-session reconcile tests: rejecting an own suggestion removes its
 * tracked change from the live document while every still-open own suggestion
 * stays applied.
 */
import { describe, expect, it } from 'vitest';
import { EditorState } from '@milkdown/kit/prose/state';
import { Schema } from '@milkdown/kit/prose/model';
import type { Node as PmNode } from '@milkdown/kit/prose/model';
import { EditorView } from '@milkdown/kit/prose/view';

import type { SuggestionRawRange } from './block-ranges';
import { createSuggestPlugin } from './suggest-plugin';
import { createSuggestSession } from './suggest-session';
import type { SuggestSession } from './suggest-session';
import { createSuggestTrackPlugin, getTrackedChanges } from './suggest-track';

const schema = new Schema({
  nodes: {
    doc: { content: 'block+', toDOM: () => ['div', 0] },
    paragraph: { group: 'block', content: 'inline*', toDOM: () => ['p', 0] },
    text: { group: 'inline', toDOM: () => ['span', 0] },
  },
});

/** Canonical block body the fixture document renders. */
const BODY = 'Body text.\n';

/** Replacement suggestion covering the leading word of the fixture body. */
const LEADING: SuggestionRawRange = {
  threadId: 'budi-leading',
  start: 0,
  end: 4,
  replace: 'Revised',
  own: true,
  outdated: false,
};

/** Replacement suggestion covering the trailing word of the fixture body. */
const TRAILING: SuggestionRawRange = {
  threadId: 'budi-trailing',
  start: 5,
  end: 9,
  replace: 'prose',
  own: true,
  outdated: false,
};

/** Build a one-paragraph document from plain text. */
function docWith(text: string): PmNode {
  return schema.nodes.doc.create(null, [
    schema.nodes.paragraph.create(null, text ? [schema.text(text)] : []),
  ]);
}

/** Mounted session plus the switch that simulates a suggestion closing. */
interface Fixture {
  view: EditorView;
  session: SuggestSession;
  setOpenRanges(ranges: SuggestionRawRange[]): void;
}

/**
 * Mount the fixture body with the tracking plugin and one Suggesting session.
 *
 * @param ranges - Own open suggestion ranges applied on start.
 * @returns The mounted view, the session and the open-range switch.
 */
function mountSession(ranges: SuggestionRawRange[] = []): Fixture {
  const doc = docWith('Body text.');
  let open = [...ranges];
  const session = createSuggestSession({
    file: 'blocks/methods.qmd',
    getBody: () => BODY,
    getRawText: () => `# Methods {#sec-methods .deo-section}\n${BODY}`,
    getOwnItems: () => [],
    getOwnRanges: () => open,
    addItem: () => undefined,
    updateItem: () => undefined,
    removeItem: () => undefined,
  });
  const state = EditorState.create({
    doc,
    plugins: [
      createSuggestTrackPlugin(doc),
      createSuggestPlugin({ isSuggesting: true, onBlocked: () => {} }),
      session.plugin,
    ],
  });
  const view = new EditorView({ mount: document.createElement('div') }, { state });
  session.start();
  return {
    view,
    session,
    setOpenRanges: (next) => {
      open = next;
    },
  };
}

describe('suggest session reconcile', () => {
  it('restores the tracked base text when no open own suggestion is left', () => {
    const mounted = mountSession([LEADING]);
    expect(mounted.view.state.doc.textContent).toBe('Revised text.');

    mounted.setOpenRanges([]);
    mounted.session.reconcile();

    expect(mounted.view.state.doc.textContent).toBe('Body text.');
  });

  it('re-applies a remaining open own suggestion on the restored base', () => {
    const mounted = mountSession([LEADING, TRAILING]);
    expect(mounted.view.state.doc.textContent).toBe('Revised prose.');

    mounted.setOpenRanges([TRAILING]);
    mounted.session.reconcile();

    expect(mounted.view.state.doc.textContent).toBe('Body prose.');
  });

  it('leaves the tracked change set holding exactly the re-applied suggestions', () => {
    const mounted = mountSession([LEADING, TRAILING]);

    mounted.setOpenRanges([TRAILING]);
    mounted.session.reconcile();

    const changes = getTrackedChanges(mounted.view.state);
    expect(changes).toHaveLength(1);
    expect(changes[0]!.deletedText).toBe('text');
    expect(changes[0]!.insertedText).toBe('prose');
  });

  it('restores the tracked base text on end while Suggesting', () => {
    const mounted = mountSession([LEADING, TRAILING]);
    expect(mounted.view.state.doc.textContent).toBe('Revised prose.');

    mounted.session.end();

    expect(mounted.view.state.doc.textContent).toBe('Body text.');
  });
});
