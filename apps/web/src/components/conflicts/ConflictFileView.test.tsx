// @vitest-environment jsdom
/**
 * ConflictFileView tests: a merged file renders its clean segments as
 * read-only markdown source and its hunks as conflict cards in document
 * order, auto-merged clean text is tagged by origin as information only,
 * decisions from the context collapse a card until Change reopens it, and a
 * path without a pending merge renders nothing.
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
const ORIGIN_PATH = 'manuscripts/demo/blocks/_origins.qmd';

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
        { kind: 'clean', text: '# Intro\n\nIntro body.\n', origin: 'base' },
        { kind: 'conflict', hunk: HUNK },
        { kind: 'clean', text: 'Closing body.\n' },
      ],
    },
    {
      path: CLEAN_PATH,
      segments: [{ kind: 'clean', text: 'Clean merged file.\n' }],
    },
    {
      path: ORIGIN_PATH,
      segments: [
        { kind: 'clean', text: 'Local paragraph.\n', origin: 'local' },
        { kind: 'clean', text: 'Remote paragraph.\n', origin: 'remote' },
        { kind: 'clean', text: 'Base paragraph.\n', origin: 'base' },
        { kind: 'clean', text: 'Both paragraph.\n', origin: 'both' },
        { kind: 'clean', text: 'Untagged paragraph.\n' },
      ],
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
 * @param authors - Remote authors keyed by path.
 * @returns The render result.
 */
function renderView(
  path: string = PATH,
  decisions: Record<string, Resolution> = {},
  resolveHunk = vi.fn(),
  authors: ConflictSession['authors'] = { [PATH]: [AUTHOR] },
) {
  return {
    resolveHunk,
    ...render(
      <ConflictProvider session={session(authors)} decisions={decisions} resolveHunk={resolveHunk}>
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

    expect(screen.getByText('Yours')).toBeInTheDocument();
    expect(screen.getByText('Remote paragraph.')).toBeInTheDocument();
    expect(screen.getByText('Theirs · @alice')).toBeInTheDocument();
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

describe('ConflictFileView hunks', () => {
  it('wraps each conflict hunk in an element tagged with its hunk id', () => {
    const { container } = renderView();

    const wrapper = container.querySelector(`[data-conflict-hunk="${HUNK.id}"]`);
    expect(wrapper).not.toBeNull();
    expect(wrapper).toContainElement(
      screen.getByRole('group', { name: `Conflict in ${PATH}` }),
    );
  });
});

describe('ConflictFileView clean origins', () => {
  it('tags a local clean segment with data-origin and the Yours label', () => {
    const { container } = renderView(ORIGIN_PATH, {}, vi.fn(), {
      [ORIGIN_PATH]: [AUTHOR],
    });

    const local = container.querySelector('[data-origin="local"]');
    expect(local).not.toBeNull();
    expect(local).toHaveClass('border-blue-500', 'bg-blue-50');
    expect(local).toHaveTextContent('Local paragraph.');
    expect(local).toHaveTextContent('Yours');
  });

  it('tags a remote clean segment with data-origin and the author label', () => {
    const { container } = renderView(ORIGIN_PATH, {}, vi.fn(), {
      [ORIGIN_PATH]: [AUTHOR],
    });

    const remote = container.querySelector('[data-origin="remote"]');
    expect(remote).not.toBeNull();
    expect(remote).toHaveClass('border-purple-500', 'bg-purple-50');
    expect(remote).toHaveTextContent('Remote paragraph.');
    expect(remote).toHaveTextContent('Theirs · @alice');
  });

  it('labels a remote segment Theirs when the author is unknown', () => {
    const { container } = renderView(ORIGIN_PATH, {}, vi.fn(), {});

    const remote = container.querySelector('[data-origin="remote"]');
    expect(remote).toHaveTextContent('Theirs');
    expect(remote).not.toHaveTextContent('@');
  });

  it('renders base, both and untagged segments plain with no label', () => {
    const { container } = renderView(ORIGIN_PATH, {}, vi.fn(), {
      [ORIGIN_PATH]: [AUTHOR],
    });

    for (const text of ['Base paragraph.', 'Both paragraph.', 'Untagged paragraph.']) {
      const pre = screen.getByText(text);
      const wrapper = pre.parentElement as HTMLElement;
      expect(wrapper).not.toHaveAttribute('data-origin');
      expect(wrapper).not.toHaveClass('border-blue-500', 'bg-blue-50');
      expect(wrapper).not.toHaveClass('border-purple-500', 'bg-purple-50');
      expect(wrapper).not.toHaveTextContent('Yours');
      expect(wrapper).not.toHaveTextContent('Theirs');
    }
    expect(container.querySelectorAll('[data-origin]')).toHaveLength(2);
  });
});

describe('ConflictFileView decisions', () => {
  it('collapses a decided hunk to its result and reopens it on Change', () => {
    renderView(PATH, { [HUNK.id]: { kind: 'local' } });

    expect(screen.getByText('Your paragraph.')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Keep yours' })).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Change' }));

    expect(screen.getByRole('button', { name: 'Keep yours' })).toBeInTheDocument();
    expect(screen.getByText('Remote paragraph.')).toBeInTheDocument();
  });

  it('reports a local resolution for the hunk through the provider resolver', () => {
    const { resolveHunk } = renderView();

    fireEvent.click(screen.getByRole('button', { name: 'Keep yours' }));

    expect(resolveHunk).toHaveBeenCalledWith(HUNK.id, { kind: 'local' });
  });
});
