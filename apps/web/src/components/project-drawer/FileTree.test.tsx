import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import { MemoryWorkspace } from '@opendraft/workspace';
import { FileTree } from './FileTree';
import type { FileTreeProps } from './FileTree';

// @vitest-environment jsdom

/** Sample working-directory paths for the tree under test. */
const PATHS = [
  'opendraft.yml',
  'manuscripts/p/article.qmd',
  'manuscripts/p/refs.bib',
  'manuscripts/p/fig.png',
];

/** Path of the file rendered as active in the default tree. */
const ACTIVE = 'manuscripts/p/article.qmd';

/**
 * Create a workspace holding the sample files. fig.png holds binary
 * content; every other file gets plain text.
 *
 * @param extra - Additional plain-text paths to include.
 * @returns A MemoryWorkspace with the sample project files.
 */
async function makeWorkspace(extra: string[] = []): Promise<MemoryWorkspace> {
  const ws = new MemoryWorkspace();
  for (const path of PATHS) {
    const content =
      path === 'manuscripts/p/fig.png' ? '\u0000\u0000\u0000PNG' : `content of ${path}`;
    await ws.writeFile(path, content);
  }
  for (const path of extra) {
    await ws.writeFile(path, 'manifest');
  }
  return ws;
}

/**
 * Render {@link FileTree} over the sample paths.
 *
 * @param overrides - Props to replace in the default configuration.
 * @returns The onOpen spy passed to the tree.
 */
async function renderTree(overrides: Partial<FileTreeProps> = {}): Promise<{
  /** Spy asserted for file-open calls. */
  onOpen: (path: string) => void;
}> {
  const onOpen = overrides.onOpen ?? vi.fn<(path: string) => void>();
  const workspace = overrides.workspace ?? (await makeWorkspace());
  render(
    <FileTree
      paths={overrides.paths ?? PATHS}
      workspace={workspace}
      activePath={overrides.activePath !== undefined ? overrides.activePath : ACTIVE}
      onOpen={onOpen}
    />,
  );
  return { onOpen };
}

/** The aria-hidden chevron span inside a folder row. */
function chevronOf(row: HTMLElement): HTMLElement {
  return row.querySelector('[aria-hidden="true"]') as HTMLElement;
}

/** Click the chevron of the named folder row to expand it. */
function expand(name: string): void {
  fireEvent.click(chevronOf(screen.getByRole('treeitem', { name })));
}

/** Expand the manuscript chain so the sample files become visible. */
function expandManuscript(): void {
  expand('manuscripts');
  expand('p');
}

/**
 * Wait until binary classification has completed for fig.png.
 */
async function waitForBinaryClassification(): Promise<void> {
  await waitFor(() => {
    expect(screen.getByRole('treeitem', { name: 'fig.png' }).getAttribute('aria-disabled')).toBe(
      'true',
    );
  });
}

describe('FileTree collapsed defaults', () => {
  it('renders only top-level rows with every folder collapsed on mount', async () => {
    await renderTree();

    const items = within(screen.getByRole('tree')).getAllByRole('treeitem');
    expect(items.map((el) => el.textContent)).toEqual(['manuscripts', 'opendraft.yml']);
    expect(
      screen.getByRole('treeitem', { name: 'manuscripts' }).getAttribute('aria-expanded'),
    ).toBe('false');
    expect(screen.queryByRole('treeitem', { name: 'p' })).toBeNull();
  });

  it('expands a folder through its chevron and reveals its children', async () => {
    await renderTree();

    expand('manuscripts');

    expect(
      screen.getByRole('treeitem', { name: 'manuscripts' }).getAttribute('aria-expanded'),
    ).toBe('true');
    expect(screen.getByRole('treeitem', { name: 'p' })).not.toBeNull();
  });

  it('keeps a folder that appears after a paths change collapsed', async () => {
    const onOpen = vi.fn<(path: string) => void>();
    const workspace = await makeWorkspace();
    const { rerender } = render(
      <FileTree paths={PATHS} workspace={workspace} activePath={ACTIVE} onOpen={onOpen} />,
    );

    rerender(
      <FileTree
        paths={[...PATHS, 'docs/notes.md']}
        workspace={workspace}
        activePath={ACTIVE}
        onOpen={onOpen}
      />,
    );

    expect(screen.getByRole('treeitem', { name: 'docs' }).getAttribute('aria-expanded')).toBe(
      'false',
    );
    expect(screen.queryByRole('treeitem', { name: 'notes.md' })).toBeNull();
  });
});

describe('FileTree ordering and selection', () => {
  it('renders folders before files, alphabetically', async () => {
    await renderTree({ paths: [...PATHS, 'docs/a.md'] });

    const items = within(screen.getByRole('tree')).getAllByRole('treeitem');
    expect(items.map((el) => el.textContent)).toEqual(['docs', 'manuscripts', 'opendraft.yml']);
  });

  it('marks the active file selected once its ancestor folders are expanded', async () => {
    await renderTree();

    expandManuscript();

    expect(
      screen.getByRole('treeitem', { name: 'article.qmd' }).getAttribute('aria-selected'),
    ).toBe('true');
  });

  it('marks the active directory selected', async () => {
    await renderTree({ activePath: 'manuscripts/p' });

    expand('manuscripts');

    expect(screen.getByRole('treeitem', { name: 'p' }).getAttribute('aria-selected')).toBe('true');
  });

  it('opens a manuscript folder on label click', async () => {
    const { onOpen } = await renderTree();

    fireEvent.click(screen.getByRole('treeitem', { name: 'manuscripts' }));

    expect(onOpen).toHaveBeenCalledWith('manuscripts');
  });
});

describe('FileTree interaction', () => {
  it('opens a file on click', async () => {
    const { onOpen } = await renderTree();

    expandManuscript();
    fireEvent.click(screen.getByRole('treeitem', { name: 'refs.bib' }));

    expect(onOpen).toHaveBeenCalledWith('manuscripts/p/refs.bib');
  });

  it('chevron toggles folder collapse without opening the folder', async () => {
    const { onOpen } = await renderTree();
    expand('manuscripts');
    const folder = screen.getByRole('treeitem', { name: 'manuscripts' });

    fireEvent.click(chevronOf(folder));

    expect(onOpen).not.toHaveBeenCalled();
    expect(folder.getAttribute('aria-expanded')).toBe('false');
    expect(screen.queryByRole('treeitem', { name: 'p' })).toBeNull();
  });

  it('marks binary files disabled and refuses to open them', async () => {
    const { onOpen } = await renderTree();

    expandManuscript();
    await waitForBinaryClassification();
    const png = screen.getByRole('treeitem', { name: 'fig.png' });
    expect(png.getAttribute('title')).toBe('Binary files are not supported');

    fireEvent.click(png);

    expect(onOpen).not.toHaveBeenCalled();
  });
});

describe('FileTree keyboard and badges', () => {
  it('moves focus with arrow keys and opens the focused file with Enter', async () => {
    const { onOpen } = await renderTree();
    expandManuscript();
    await waitForBinaryClassification();
    const tree = screen.getByRole('tree');

    fireEvent.keyDown(tree, { key: 'ArrowDown' });
    expect((document.activeElement as HTMLElement).textContent).toBe('fig.png');
    fireEvent.keyDown(tree, { key: 'ArrowDown' });
    expect((document.activeElement as HTMLElement).textContent).toBe('refs.bib');
    fireEvent.keyDown(tree, { key: 'Enter' });
    expect(onOpen).toHaveBeenCalledWith('manuscripts/p/refs.bib');

    fireEvent.keyDown(tree, { key: 'ArrowUp' });
    expect((document.activeElement as HTMLElement).textContent).toBe('fig.png');
    fireEvent.keyDown(tree, { key: 'Enter' });
    expect(onOpen).toHaveBeenCalledTimes(1);
  });

  it('shows a derived badge when the article has a blocks manifest', async () => {
    await renderTree({ paths: [...PATHS, 'manuscripts/p/blocks/manifest.json'] });

    expandManuscript();

    const article = screen.getByText('article.qmd').closest('[role="treeitem"]');
    expect(article).not.toBeNull();
    expect(within(article as HTMLElement).getByText('derived')).toBeDefined();
  });
});
