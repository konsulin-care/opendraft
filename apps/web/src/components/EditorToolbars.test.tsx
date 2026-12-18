// @vitest-environment jsdom
/**
 * EditorToolbars merge suppression: no formatting or keyboard toolbar while a
 * conflict session is pending.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { ConflictProvider } from '../conflicts/conflict-context';
import type { ConflictSession } from '../conflicts/session-store';
import { INACTIVE_STATE } from '../editor-commands/types';
import type { EditorCommands } from '../editor-commands/types';
import { EditorToolbars } from './EditorToolbars';

afterEach(() => cleanup());

// jsdom measures every width as 0, so keep a stable inline toolbar count.
vi.mock('./use-overflow-count', () => ({
  useOverflowCount: ({ itemCount }: { itemCount: number }) => ({
    visibleCount: Math.min(6, itemCount),
    rowRef: { current: null },
    moreRef: { current: null },
    setItemRef: () => () => undefined,
  }),
}));

/** Build a stub command set for the toolbar. */
function fakeCommands(): EditorCommands {
  const noop = vi.fn();
  return {
    canFormat: true,
    undo: noop,
    redo: noop,
    toggleBold: noop,
    toggleItalic: noop,
    toggleStrike: noop,
    toggleInlineCode: noop,
    toggleLink: noop,
    insertCitation: noop,
    inlineMath: noop,
    setHeading: noop,
    bulletList: noop,
    orderedList: noop,
    taskList: noop,
    blockquote: noop,
    codeBlock: noop,
    table: noop,
    hr: noop,
    image: noop,
    activeState: () => INACTIVE_STATE,
  };
}

/** Build a pending conflict session with no hunks. */
function pendingSession(): ConflictSession {
  return {
    kind: 'update',
    baseSha: 'base',
    localSha: 'local',
    remoteSha: 'remote',
    branch: 'draft',
    merge: { files: [], deleted: [] },
    authors: {},
    createdAt: '2026-01-01T00:00:00.000Z',
  };
}

describe('EditorToolbars during a pending merge', () => {
  it('renders no formatting toolbar while a merge session is pending', () => {
    const { container } = render(
      <ConflictProvider session={pendingSession()}>
        <EditorToolbars commands={fakeCommands()} />
      </ConflictProvider>,
    );

    expect(container.querySelector('[aria-label="Formatting"]')).toBeNull();
    expect(container.querySelector('[role="toolbar"]')).toBeNull();
    expect(container).toBeEmptyDOMElement();
  });

  it('renders no keyboard bar while a merge session is pending and the keyboard is open', () => {
    const { container } = render(
      <ConflictProvider session={pendingSession()}>
        <EditorToolbars commands={fakeCommands()} open bottomOffset={0} />
      </ConflictProvider>,
    );

    expect(container.querySelector('[aria-label="Keyboard bar"]')).toBeNull();
    expect(container).toBeEmptyDOMElement();
  });

  it('renders the formatting toolbar when no merge session is pending', () => {
    const { container } = render(
      <ConflictProvider session={null}>
        <EditorToolbars commands={fakeCommands()} />
      </ConflictProvider>,
    );

    expect(container.querySelector('[aria-label="Formatting"]')).not.toBeNull();
  });
});
