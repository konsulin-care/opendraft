// @vitest-environment jsdom
/**
 * ConflictFileView tests: a merged file renders its clean segments as
 * read-only markdown source and its hunks as conflict cards in document
 * order, decisions from the context collapse a card until Change reopens
 * it, and a path without a pending merge renders nothing.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import type { ConflictHunk, Resolution, TreeMerge } from '@opendraft/manuscript';
import type { ConflictSession } from '../../conflicts/session-store';
import { ConflictProvider } from '../../conflicts/conflict-context';
import { ConflictFileView } from './ConflictFileView';

vi.mock('../SourceEditor', () => ({
  SourceEditor: ({
    value,
    onChange,
  }: {
    value: string;
    onChange: (value: string) => void;
  }) => (
    <textarea
      aria-label="Combined text"
      value={value}
      onChange={(event) => onChange(event.target.value)}
    />
  ),
}));

afterEach(cleanup);

const PATH = 'manuscripts/demo/blocks/_intro.qmd';
const CLEAN_PATH = 'manuscripts/demo/blocks/_outro.qmd';

const HUNK: ConflictHunk = {
  id: 'hunk-1',
  path: PATH,
  base: 'Original paragraph.',
  local: 'Your paragraph.',
  remote: 'Remote paragraph.',
};

const MERGE: TreeMerge = {
  deleted: [],
  files: [
    {
      path: PATH,
      segments: [
        { kind: 'clean', text: '# Intro\n\nIntro body.\n' },
        { kind: 'conflict', hunk: HUNK },
        { kind: 'clean', text: 'Closing body.\n' },
      ],
    },
    {
      path: CLEAN_PATH,
      segments: [{ kind: 'clean', text: 'Clean merged file.\n' }],
    },
  ],
};

const AUTHOR = { name: 'alice', timestamp: new Date().toISOString() };

/**
 * Build a pending session around the shared tree merge.
 *
 * @param authors - Remote authors keyed by path.
 * @returns The conflict session.
 */
function session(authors: ConflictSession['authors'] = { [PATH]: [AUTHOR] }): ConflictSession {
  return {
    kind: 'save',
    baseSha: 'base',
    localSha: 'local',
    remoteSha: 'remote',
    branch: 'draft',
    merge: MERGE,
    authors,
    createdAt: new Date().toISOString(),
  };
}

/**
 * Render the conflict view for a path inside a provider.
 *
 * @param path - Path to render.
 * @param decisions - Decisions handed to the provider.
 * @param resolveHunk - Resolver spy handed to the provider.
 * @returns The render result.
 */
function renderView(
  path: string = PATH,
  decisions: Record<string, Resolution> = {},
  resolveHunk = vi.fn(),
) {
  return {
    resolveHunk,
    ...render(
      <ConflictProvider session={session()} decisions={decisions} resolveHunk={resolveHunk}>
        <ConflictFileView path={path} />
      </ConflictProvider>,
    ),
  };
}

describe('ConflictFileView content', () => {
  it('renders clean segments as read-only source and cards in document order', () => {
    const { container } = renderView();

    const clean = screen.getAllByTestId('conflict-clean');
    expect(clean).toHaveLength(2);
    expect(clean[0]).toHaveTextContent('Intro body.');
    expect(clean[1]).toHaveTextContent('Closing body.');
    for (const segment of clean) expect(segment).toHaveAttribute('aria-readonly', 'true');

    const text = container.textContent ?? '';
    expect(text.indexOf('Intro body.')).toBeLessThan(text.indexOf('Your paragraph.'));
    expect(text.indexOf('Your paragraph.')).toBeLessThan(text.indexOf('Closing body.'));
    expect(screen.getByRole('group', { name: `Conflict in ${PATH}` })).toBeInTheDocument();
  });

  it('labels the remote pane with the author recorded for the path', () => {
    renderView();

    expect(screen.getByText('Your version')).toBeInTheDocument();
    expect(screen.getByText('Remote paragraph.')).toBeInTheDocument();
    expect(screen.getByText('@alice · just now')).toBeInTheDocument();
  });

  it('renders a file whose merge is clean as read-only source', () => {
    renderView(CLEAN_PATH);

    expect(screen.getByTestId('conflict-file-view')).toHaveAttribute(
      'data-conflict-path',
      CLEAN_PATH,
    );
    expect(screen.getByText('Clean merged file.')).toBeInTheDocument();
    expect(screen.queryByRole('group')).not.toBeInTheDocument();
  });

  it('renders nothing for a file without a pending merge', () => {
    const { container } = renderView('manuscripts/other.md');

    expect(container).toBeEmptyDOMElement();
  });

  it('renders nothing without a conflict provider', () => {
    const { container } = render(<ConflictFileView path={PATH} />);

    expect(container).toBeEmptyDOMElement();
  });
});

describe('ConflictFileView decisions', () => {
  it('collapses a decided hunk to its result and reopens it on Change', () => {
    renderView(PATH, { [HUNK.id]: { kind: 'local' } });

    expect(screen.getByText('Your paragraph.')).toBeInTheDocument();
    expect(screen.queryByText('Use yours')).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Change' }));

    expect(screen.getByRole('button', { name: 'Use yours' })).toBeInTheDocument();
    expect(screen.getByText('Remote paragraph.')).toBeInTheDocument();
  });

  it('reports a local resolution for the hunk through the provider resolver', () => {
    const { resolveHunk } = renderView();

    fireEvent.click(screen.getByRole('button', { name: 'Use yours' }));

    expect(resolveHunk).toHaveBeenCalledWith(HUNK.id, { kind: 'local' });
  });
});
