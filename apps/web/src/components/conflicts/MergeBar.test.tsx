// @vitest-environment jsdom
/**
 * MergeBar tests: progress display, Finish gating, bulk decisions scoped to
 * the active manuscript, cancel confirmation and navigation.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import type { ConflictHunk, Decisions, Resolution, TreeMerge } from '@opendraft/manuscript';
import { ConflictProvider } from '../../conflicts/conflict-context';
import type { ConflictSession } from '../../conflicts/session-store';
import { MergeBar } from './MergeBar';

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const ARTICLE = 'manuscripts/paper/article.qmd';
const OTHER = 'manuscripts/other/article.qmd';
const FLAT = 'notes.yml';

/** Build a conflict hunk fixture. */
function hunk(id: string, path: string): ConflictHunk {
  return { id, path, base: 'base', local: 'local', remote: 'remote' };
}

const MERGE: TreeMerge = {
  deleted: [],
  files: [
    {
      path: ARTICLE,
      segments: [
        { kind: 'conflict', hunk: hunk('a1', ARTICLE) },
        { kind: 'conflict', hunk: hunk('a2', ARTICLE) },
      ],
    },
    {
      path: OTHER,
      segments: [{ kind: 'conflict', hunk: hunk('o1', OTHER) }],
    },
    {
      path: FLAT,
      segments: [{ kind: 'conflict', hunk: hunk('f1', FLAT) }],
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

/** Props accepted by renderBar. */
interface BarOptions {
  decisions?: Decisions;
  resolveHunk?: (hunkId: string, resolution: Resolution) => Promise<void> | void;
  finishMerge?: () => Promise<void> | void;
  abortMerge?: () => Promise<void> | void;
  openFile?: (path: string) => void;
  activePath?: string;
}

/** Render the merge bar inside a conflict provider. */
function renderBar(options: BarOptions = {}) {
  const resolveHunk = options.resolveHunk ?? vi.fn();
  const finishMerge = options.finishMerge ?? vi.fn();
  const abortMerge = options.abortMerge ?? vi.fn();
  const openFile = options.openFile ?? vi.fn();
  render(
    <ConflictProvider
      session={SESSION}
      decisions={options.decisions ?? {}}
      resolveHunk={resolveHunk}
      finishMerge={finishMerge}
      abortMerge={abortMerge}
    >
      <MergeBar activePath={options.activePath ?? ARTICLE} openFile={openFile} />
    </ConflictProvider>,
  );
  return { resolveHunk, finishMerge, abortMerge, openFile };
}

describe('MergeBar progress and finish', () => {
  it('shows resolved counts and disables Finish with a remaining hint while hunks are undecided', () => {
    const { finishMerge } = renderBar({ decisions: { a1: { kind: 'local' } } });

    expect(screen.getByText('Merging changes from GitHub')).toBeInTheDocument();
    expect(screen.getByText('1 of 4 resolved')).toBeInTheDocument();
    const finish = screen.getByRole('button', { name: 'Finish merge' });
    expect(finish).toBeDisabled();
    expect(screen.getByText('Resolve 3 more')).toBeInTheDocument();
    fireEvent.click(finish);
    expect(finishMerge).not.toHaveBeenCalled();
  });

  it('enables Finish and calls finishMerge once every hunk is decided', () => {
    const { finishMerge } = renderBar({
      decisions: {
        a1: { kind: 'local' },
        a2: { kind: 'local' },
        o1: { kind: 'remote' },
        f1: { kind: 'remote' },
      },
    });

    expect(screen.getByText('4 of 4 resolved')).toBeInTheDocument();
    const finish = screen.getByRole('button', { name: 'Finish merge' });
    expect(finish).toBeEnabled();
    fireEvent.click(finish);
    expect(finishMerge).toHaveBeenCalledTimes(1);
  });
});

describe('MergeBar bulk decisions', () => {
  it('resolves only the active manuscript after confirmation', () => {
    vi.spyOn(window, 'confirm').mockReturnValue(true);
    const { resolveHunk } = renderBar({ activePath: ARTICLE });

    fireEvent.click(screen.getByRole('button', { name: 'Keep all yours' }));

    expect(window.confirm).toHaveBeenCalledTimes(1);
    expect(resolveHunk).toHaveBeenCalledTimes(2);
    expect(resolveHunk).toHaveBeenCalledWith('a1', { kind: 'local' });
    expect(resolveHunk).toHaveBeenCalledWith('a2', { kind: 'local' });
    expect(resolveHunk).not.toHaveBeenCalledWith('o1', expect.anything());
  });

  it('does nothing when the bulk confirmation is declined', () => {
    vi.spyOn(window, 'confirm').mockReturnValue(false);
    const { resolveHunk } = renderBar();

    fireEvent.click(screen.getByRole('button', { name: 'Keep all theirs' }));

    expect(resolveHunk).not.toHaveBeenCalled();
  });
});

describe('MergeBar cancel', () => {
  it('calls abortMerge after confirmation', () => {
    vi.spyOn(window, 'confirm').mockReturnValue(true);
    const { abortMerge } = renderBar();

    fireEvent.click(screen.getByRole('button', { name: 'Cancel merge' }));

    expect(window.confirm).toHaveBeenCalledTimes(1);
    expect(abortMerge).toHaveBeenCalledTimes(1);
  });

  it('does nothing when the cancel confirmation is declined', () => {
    vi.spyOn(window, 'confirm').mockReturnValue(false);
    const { abortMerge } = renderBar();

    fireEvent.click(screen.getByRole('button', { name: 'Cancel merge' }));

    expect(abortMerge).not.toHaveBeenCalled();
  });
});

describe('MergeBar rendering without a session', () => {
  it('renders nothing when no merge session is pending', () => {
    const { container } = render(
      <ConflictProvider session={null}>
        <MergeBar activePath={ARTICLE} openFile={vi.fn()} />
      </ConflictProvider>,
    );

    expect(container).toBeEmptyDOMElement();
  });
});
