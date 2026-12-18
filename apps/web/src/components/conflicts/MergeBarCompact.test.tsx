// @vitest-environment jsdom
/**
 * Compact MergeBar tests: the narrow bottom bar, the merge actions sheet and
 * hiding the bottom bar while the on-screen keyboard is open.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import type { ConflictHunk, Decisions, TreeMerge } from '@opendraft/manuscript';
import { ConflictProvider } from '../../conflicts/conflict-context';
import type { ConflictSession } from '../../conflicts/session-store';
import { NARROW_QUERY } from '../../hooks/use-media-query';
import { MergeBar } from './MergeBar';

const ARTICLE = 'manuscripts/paper/article.qmd';

/** Build a conflict hunk fixture. */
function hunk(id: string): ConflictHunk {
  return { id, path: ARTICLE, base: 'base', local: 'local', remote: 'remote' };
}

const MERGE: TreeMerge = {
  deleted: [],
  files: [
    {
      path: ARTICLE,
      segments: [
        { kind: 'conflict', hunk: hunk('a1') },
        { kind: 'conflict', hunk: hunk('a2') },
      ],
    },
  ],
};

const SESSION: ConflictSession = {
  kind: 'update',
  baseSha: 'base',
  localSha: 'local',
  remoteSha: 'remote',
  branch: 'draft',
  merge: MERGE,
  authors: {},
  createdAt: '2026-01-01T00:00:00.000Z',
};

const originalVisualViewport = Object.getOwnPropertyDescriptor(window, 'visualViewport');
const originalInnerHeight = Object.getOwnPropertyDescriptor(window, 'innerHeight');

/**
 * Install a matchMedia stub for the narrow viewport and optional coarse pointer.
 *
 * @param coarse - Whether `(pointer: coarse)` should match.
 */
function stubMatchMedia(coarse = false): void {
  vi.stubGlobal(
    'matchMedia',
    vi.fn((query: string) => ({
      matches: query === NARROW_QUERY || (coarse && query === '(pointer: coarse)'),
      media: query,
      onchange: null,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      addListener: vi.fn(),
      removeListener: vi.fn(),
      dispatchEvent: vi.fn(),
    })),
  );
}

/** Render the merge bar on a narrow viewport with two undecided hunks. */
function renderCompact(decisions: Decisions = {}) {
  const resolveHunk = vi.fn();
  render(
    <ConflictProvider session={SESSION} decisions={decisions} resolveHunk={resolveHunk}>
      <MergeBar activePath={ARTICLE} openFile={vi.fn()} />
    </ConflictProvider>,
  );
  return { resolveHunk };
}

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  if (originalVisualViewport) {
    Object.defineProperty(window, 'visualViewport', originalVisualViewport);
  } else {
    Reflect.deleteProperty(window, 'visualViewport');
  }
  if (originalInnerHeight) {
    Object.defineProperty(window, 'innerHeight', originalInnerHeight);
  } else {
    Reflect.deleteProperty(window, 'innerHeight');
  }
});

describe('MergeBarCompact', () => {
  it('renders the compact bottom bar controls on a narrow viewport', () => {
    stubMatchMedia();
    renderCompact();

    expect(screen.getByText('Merging changes from GitHub')).toBeInTheDocument();
    const bar = screen.getByTestId('merge-bar-compact');
    expect(bar.className).toContain('fixed inset-x-0 bottom-0');
    expect(bar.className).toContain('pb-[env(safe-area-inset-bottom)]');
    expect(screen.getByRole('button', { name: 'Previous conflict' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '0 / 2' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Next conflict' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'More merge actions' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Finish' })).toBeDisabled();
  });

  it('opens the merge actions sheet from the More merge actions button', () => {
    stubMatchMedia();
    renderCompact();

    fireEvent.click(screen.getByRole('button', { name: 'More merge actions' }));

    const sheet = screen.getByRole('dialog');
    expect(sheet).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Keep all yours (this manuscript)' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Keep all theirs (this manuscript)' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Cancel merge' })).toBeInTheDocument();
  });

  it('hides the bottom bar while the on-screen keyboard is open', () => {
    stubMatchMedia(true);
    Object.defineProperty(window, 'innerHeight', { value: 800, configurable: true, writable: true });
    Object.defineProperty(window, 'visualViewport', {
      value: {
        height: 400,
        width: 390,
        offsetTop: 0,
        offsetLeft: 0,
        scale: 1,
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
      },
      configurable: true,
    });
    renderCompact();

    expect(screen.getByText('Merging changes from GitHub')).toBeInTheDocument();
    expect(screen.queryByTestId('merge-bar-compact')).not.toBeInTheDocument();
  });
});
