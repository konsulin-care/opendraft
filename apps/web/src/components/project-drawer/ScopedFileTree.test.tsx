// @vitest-environment jsdom
import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import { MemoryWorkspace } from '@opendraft/workspace';
import { ScopedFileTree } from './ScopedFileTree';
import type { ScopedFileTreeProps } from './ScopedFileTree';

/** Sample working-directory paths for the tree under test. */
const PATHS = [
  'opendraft.yml',
  'manuscripts/p/article.qmd',
  'manuscripts/p/refs.bib',
  'manuscripts/p/fig.png',
  'manuscripts/other/article.qmd',
];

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
    await ws.writeFile(path, `content of ${path}`);
  }
  return ws;
}

/**
 * Render {@link ScopedFileTree} over the sample paths.
 *
 * @param overrides - Props to replace in the default configuration.
 * @returns The onOpen spy passed to the tree and the rerender handle.
 */
async function renderTree(overrides: Partial<ScopedFileTreeProps> = {}): Promise<{
  /** Spy asserted for file-open calls. */
  onOpen: (path: string) => void;
  /** Re-render the tree with replaced props. */
  rerender: (next: Partial<ScopedFileTreeProps>) => void;
}> {
  const onOpen = overrides.onOpen ?? vi.fn<(path: string) => void>();
  const workspace = overrides.workspace ?? (await makeWorkspace());
  const view = render(
    <ScopedFileTree
      paths={overrides.paths ?? PATHS}
      workspace={workspace}
      activePath={overrides.activePath !== undefined ? overrides.activePath : null}
      onOpen={onOpen}
      manuscriptId={overrides.manuscriptId !== undefined ? overrides.manuscriptId : 'p'}
    />,
  );
  const rerender = (next: Partial<ScopedFileTreeProps>): void => {
    view.rerender(
      <ScopedFileTree
        paths={next.paths ?? overrides.paths ?? PATHS}
        workspace={next.workspace ?? workspace}
        activePath={next.activePath !== undefined ? next.activePath : overrides.activePath ?? null}
        onOpen={next.onOpen ?? onOpen}
        manuscriptId={
          next.manuscriptId !== undefined
            ? next.manuscriptId
            : overrides.manuscriptId !== undefined
              ? overrides.manuscriptId
              : 'p'
        }
      />,
    );
  };
  return { onOpen, rerender };
}

describe('ScopedFileTree with a manuscript', () => {
  it('lists only the manuscript files at top level and opens repo-relative paths', async () => {
    const { onOpen } = await renderTree();
    await waitFor(() => {
      expect(
        screen.getByRole('treeitem', { name: 'fig.png' }).getAttribute('aria-disabled'),
      ).toBe('true');
    });

    const items = within(screen.getByRole('tree')).getAllByRole('treeitem');
    expect(items.map((el) => el.textContent)).toEqual(['article.qmd', 'fig.png', 'refs.bib']);

    fireEvent.click(screen.getByRole('treeitem', { name: 'article.qmd' }));
    expect(onOpen).toHaveBeenCalledWith('manuscripts/p/article.qmd');
  });

  it('switches to the hide label and reveals repository files when pressed', async () => {
    await renderTree();

    const toggle = screen.getByRole('button', { name: 'Show all files' });
    expect(toggle.getAttribute('aria-pressed')).toBe('false');
    expect(toggle.className).toContain('underline');
    expect(toggle.className).not.toContain('border');
    expect(screen.queryByRole('treeitem', { name: 'opendraft.yml' })).toBeNull();

    fireEvent.click(toggle);

    const hide = screen.getByRole('button', { name: 'Hide other files' });
    expect(hide.getAttribute('aria-pressed')).toBe('true');
    expect(screen.getByRole('treeitem', { name: 'opendraft.yml' })).not.toBeNull();
    expect(screen.getByRole('treeitem', { name: 'manuscripts' })).not.toBeNull();
  });

  it('restores the manuscript scope and the show label when pressed again', async () => {
    await renderTree();

    fireEvent.click(screen.getByRole('button', { name: 'Show all files' }));
    fireEvent.click(screen.getByRole('button', { name: 'Hide other files' }));

    expect(screen.getByRole('button', { name: 'Show all files' }).getAttribute('aria-pressed')).toBe(
      'false',
    );
    expect(screen.queryByRole('treeitem', { name: 'opendraft.yml' })).toBeNull();
  });
});

describe('ScopedFileTree reveal on show-all', () => {
  it('expands the folders leading to the active file', async () => {
    await renderTree({ activePath: 'manuscripts/p/article.qmd' });

    fireEvent.click(screen.getByRole('button', { name: 'Show all files' }));

    expect(
      screen.getByRole('treeitem', { name: 'manuscripts' }).getAttribute('aria-expanded'),
    ).toBe('true');
    expect(screen.getByRole('treeitem', { name: 'p' }).getAttribute('aria-expanded')).toBe('true');
    expect(
      screen.getByRole('treeitem', { name: 'article.qmd' }).getAttribute('aria-selected'),
    ).toBe('true');
  });

  it('expands the active manuscript folder itself', async () => {
    await renderTree({ activePath: 'manuscripts/p' });

    fireEvent.click(screen.getByRole('button', { name: 'Show all files' }));

    const folder = screen.getByRole('treeitem', { name: 'p' });
    await waitFor(() => {
      expect(folder.getAttribute('aria-expanded')).toBe('true');
    });
    expect(folder.getAttribute('aria-selected')).toBe('true');
    expect(screen.getByRole('treeitem', { name: 'article.qmd' })).not.toBeNull();
  });

  it('reveals a new active path while the repository tree is shown', async () => {
    const paths = [...PATHS, 'docs/notes.md'];
    const { rerender } = await renderTree({
      paths,
      workspace: await makeWorkspace(['docs/notes.md']),
      activePath: 'manuscripts/p/article.qmd',
    });

    fireEvent.click(screen.getByRole('button', { name: 'Show all files' }));
    rerender({ paths, activePath: 'docs/notes.md' });

    expect(screen.getByRole('treeitem', { name: 'docs' }).getAttribute('aria-expanded')).toBe('true');
    expect(
      screen.getByRole('treeitem', { name: 'notes.md' }).getAttribute('aria-selected'),
    ).toBe('true');
  });
});

describe('ScopedFileTree without a manuscript', () => {
  it('renders the full tree and no toggle', async () => {
    await renderTree({ manuscriptId: null });

    expect(screen.queryByRole('button', { name: 'Show all files' })).toBeNull();
    expect(screen.getByRole('treeitem', { name: 'opendraft.yml' })).not.toBeNull();
    expect(screen.getByRole('treeitem', { name: 'manuscripts' })).not.toBeNull();
  });
});
