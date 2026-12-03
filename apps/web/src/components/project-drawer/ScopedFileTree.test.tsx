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
 * @returns A MemoryWorkspace with the sample project files.
 */
async function makeWorkspace(): Promise<MemoryWorkspace> {
  const ws = new MemoryWorkspace();
  for (const path of PATHS) {
    const content =
      path === 'manuscripts/p/fig.png' ? '\u0000\u0000\u0000PNG' : `content of ${path}`;
    await ws.writeFile(path, content);
  }
  return ws;
}

/**
 * Render {@link ScopedFileTree} over the sample paths.
 *
 * @param overrides - Props to replace in the default configuration.
 * @returns The onOpen spy passed to the tree.
 */
async function renderTree(overrides: Partial<ScopedFileTreeProps> = {}): Promise<{
  /** Spy asserted for file-open calls. */
  onOpen: (path: string) => void;
}> {
  const onOpen = overrides.onOpen ?? vi.fn<(path: string) => void>();
  const workspace = overrides.workspace ?? (await makeWorkspace());
  render(
    <ScopedFileTree
      paths={overrides.paths ?? PATHS}
      workspace={workspace}
      activePath={overrides.activePath !== undefined ? overrides.activePath : null}
      onOpen={onOpen}
      manuscriptId={overrides.manuscriptId !== undefined ? overrides.manuscriptId : 'p'}
    />,
  );
  return { onOpen };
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

describe('ScopedFileTree without a manuscript', () => {
  it('renders the full tree and no toggle', async () => {
    await renderTree({ manuscriptId: null });

    expect(screen.queryByRole('button', { name: 'Show all files' })).toBeNull();
    expect(screen.getByRole('treeitem', { name: 'opendraft.yml' })).not.toBeNull();
    expect(screen.getByRole('treeitem', { name: 'manuscripts' })).not.toBeNull();
  });
});
