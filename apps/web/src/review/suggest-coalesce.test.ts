import { describe, expect, it } from 'vitest';

import type { CoalesceEdit, CoalesceItem } from './suggest-coalesce';
import { authorOfItemId, coalesceEdit } from './suggest-coalesce';

/** Block file every fixture points at. */
const FILE = 'blocks/_intro.qmd';

/** Author login used by the fixtures. */
const LOGIN = 'sari';

/** Build one of the author's own draft suggestions. */
function suggestion(overrides: Partial<CoalesceItem> = {}): CoalesceItem {
  return {
    id: `${LOGIN}-7k2f`,
    file: FILE,
    start: 6,
    end: 11,
    exact: 'world',
    prefix: 'Hello ',
    suffix: '!',
    replace: 'earth',
    base: 'a'.repeat(40),
    ...overrides,
  };
}

/** Build a captured raw-text edit on the same file. */
function edit(overrides: Partial<CoalesceEdit> = {}): CoalesceEdit {
  return {
    start: 0,
    end: 0,
    exact: '',
    prefix: '',
    suffix: '',
    replace: '',
    file: FILE,
    ...overrides,
  };
}

/** Append a character right after the author's own suggestion. */
function typeAfterSuggestion(): ReturnType<typeof coalesceEdit> {
  const typed = edit({
    start: 11,
    end: 11,
    exact: '',
    prefix: 'Hello world',
    suffix: '!',
    replace: '!',
  });
  return coalesceEdit([suggestion()], LOGIN, typed);
}

/** Delete text immediately before the author's own suggestion. */
function deleteBeforeSuggestion(): ReturnType<typeof coalesceEdit> {
  const item = suggestion({
    start: 4,
    end: 9,
    exact: 'world',
    prefix: 'big ',
    suffix: '!',
  });
  const removed = edit({
    start: 0,
    end: 4,
    exact: 'big ',
    prefix: '',
    suffix: ' world',
    replace: '',
  });
  return coalesceEdit([item], LOGIN, removed);
}

/** Replace text far away from the author's own suggestion. */
function editAwayFromSuggestion(): ReturnType<typeof coalesceEdit> {
  const replaced = edit({
    start: 20,
    end: 25,
    exact: 'intro',
    prefix: 'Later ',
    suffix: ' text',
    replace: 'opening',
  });
  return coalesceEdit([suggestion()], LOGIN, replaced);
}

describe('authorOfItemId', () => {
  it('returns an empty login for an anonymous id', () => {
    expect(authorOfItemId('-k2f9ab')).toBe('');
  });

  it('returns the login for a named id', () => {
    expect(authorOfItemId('budi-k2f9ab')).toBe('budi');
  });

  it('extends an anonymous suggestion when the login is empty', () => {
    const anonymous = suggestion({ id: '-k2f9ab' });
    const typed = edit({
      start: 11,
      end: 11,
      exact: '',
      prefix: 'Hello world',
      suffix: '!',
      replace: '!',
    });
    expect(coalesceEdit([anonymous], '', typed)).toMatchObject({
      kind: 'update',
      id: '-k2f9ab',
      patch: { replace: 'earth!' },
    });
  });
});

describe('coalesceEdit', () => {
  it('extends the replace text when typing next to an own suggestion', () => {
    expect(typeAfterSuggestion()).toMatchObject({
      kind: 'update',
      id: `${LOGIN}-7k2f`,
      patch: { replace: 'earth!' },
    });
  });

  it('grows the exact range when deleting past an own suggestion start', () => {
    expect(deleteBeforeSuggestion()).toMatchObject({
      kind: 'update',
      id: `${LOGIN}-7k2f`,
      patch: { start: 0, exact: 'big world' },
    });
  });

  it('creates a new item when the edit is away from every own suggestion', () => {
    expect(editAwayFromSuggestion()).toMatchObject({
      kind: 'add',
      input: {
        file: FILE,
        start: 20,
        end: 25,
        exact: 'intro',
        prefix: 'Later ',
        suffix: ' text',
        replace: 'opening',
      },
    });
  });
});
