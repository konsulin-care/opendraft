// @vitest-environment jsdom
/**
 * ConflictList tests: undecided hunks are grouped by file, block files offer a
 * jump action instead of inline cards, and non-block files (.yml/.bib) resolve
 * their hunks inside the list.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import type { ConflictHunk, Resolution, TreeMerge } from '@opendraft/manuscript';
import type { ConflictSession } from '../../conflicts/session-store';
import { ConflictProvider } from '../../conflicts/conflict-context';
import { ConflictList } from './ConflictList';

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

const YAML_PATH = 'manuscripts/demo/opendraft.yml';
const BIB_PATH = 'manuscripts/demo/references.bib';
const BLOCK_PATH = 'manuscripts/demo/blocks/_intro.qmd';

function hunk(path: string, id: string, local: string, remote: string): ConflictHunk {
  return { id, path, base: 'Original.', local, remote };
}

const YAML_HUNK = hunk(YAML_PATH, 'yaml-1', 'title: Mine', 'title: Theirs');
const BIB_HUNK = hunk(BIB_PATH, 'bib-1', '@book{mine}', '@book{theirs}');
const BLOCK_HUNK = hunk(BLOCK_PATH, 'block-1', 'Your paragraph.', 'Remote paragraph.');
const DECIDED_HUNK = hunk(BLOCK_PATH, 'block-2', 'Done.', 'Finished.');

const MERGE: TreeMerge = {
  deleted: [],
  files: [
    { path: BIB_PATH, segments: [{ kind: 'conflict', hunk: BIB_HUNK }] },
    {
      path: BLOCK_PATH,
      segments: [
        { kind: 'clean', text: '# Intro\n' },
        { kind: 'conflict', hunk: BLOCK_HUNK },
        { kind: 'conflict', hunk: DECIDED_HUNK },
      ],
    },
    { path: YAML_PATH, segments: [{ kind: 'conflict', hunk: YAML_HUNK }] },
  ],
};

function session(): ConflictSession {
  return {
    kind: 'save',
    baseSha: 'base',
    localSha: 'local',
    remoteSha: 'remote',
    branch: 'draft',
    merge: MERGE,
    authors: { [YAML_PATH]: [{ name: 'alice', timestamp: new Date().toISOString() }] },
    createdAt: new Date().toISOString(),
  };
}

function renderList(decisions: Record<string, Resolution> = {}, resolveHunk = vi.fn(), onJump = vi.fn()) {
  const result = render(
    <ConflictProvider session={session()} decisions={decisions} resolveHunk={resolveHunk}>
      <ConflictList onJump={onJump} />
    </ConflictProvider>,
  );
  return { ...result, resolveHunk, onJump };
}

describe('ConflictList grouping', () => {
  it('groups undecided hunks by file and leaves decided hunks out', () => {
    renderList({ [DECIDED_HUNK.id]: { kind: 'local' } });

    const groups = screen.getAllByTestId('conflict-file');
    expect(groups.map((group) => group.getAttribute('data-conflict-path'))).toEqual([
      BIB_PATH,
      BLOCK_PATH,
      YAML_PATH,
    ]);
    expect(groups[1]).toHaveTextContent('1 conflict');
    expect(screen.queryByText('Finished.')).not.toBeInTheDocument();
  });

  it('jumps to the block of a block file through the jump action', () => {
    const { onJump } = renderList();

    fireEvent.click(screen.getByRole('button', { name: `Jump to ${BLOCK_PATH}` }));

    expect(onJump).toHaveBeenCalledWith(BLOCK_PATH);
  });
});

describe('ConflictList non-block files', () => {
  it('renders inline cards for yml and bib files instead of a jump action', () => {
    renderList();

    expect(screen.getByText('title: Mine')).toBeInTheDocument();
    expect(screen.getByText('title: Theirs')).toBeInTheDocument();
    expect(screen.getByText('@book{mine}')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: `Jump to ${YAML_PATH}` })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: `Jump to ${BIB_PATH}` })).not.toBeInTheDocument();
  });

  it('resolves a yml hunk inside the list', () => {
    const { resolveHunk } = renderList();
    const card = screen.getByRole('group', { name: `Conflict in ${YAML_PATH}` });

    fireEvent.click(within(card).getByRole('button', { name: 'Use theirs' }));

    expect(resolveHunk).toHaveBeenCalledWith(YAML_HUNK.id, { kind: 'remote' });
  });
});

describe('ConflictList without a pending merge', () => {
  it('renders nothing outside a provider', () => {
    const { container } = render(<ConflictList />);

    expect(container).toBeEmptyDOMElement();
  });
});
