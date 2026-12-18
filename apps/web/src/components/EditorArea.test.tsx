import { afterEach, describe, it, expect, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import { MemoryWorkspace } from '@opendraft/workspace';
import type { ProjectSourceGitHub } from '@opendraft/workspace';
import type { BffSession } from '../github/bff-client';
import { ConflictProvider } from '../conflicts/conflict-context';
import type { ConflictSession } from '../conflicts/session-store';
import { EditorArea } from './EditorArea';
import type { EditorAreaProps } from './EditorArea';
import type { ManuscriptViewProps } from './ManuscriptView';

// @vitest-environment jsdom

const GITHUB: ProjectSourceGitHub = {
  kind: 'github', owner: 'octocat', repo: 'draft', branch: 'main',
  upstream: { owner: 'acme', repo: 'paper', defaultBranch: 'main' },
  private: false, pushed: true, syncedSha: 'abc123', digest: {}, pullNumber: null,
};

const SESSION: BffSession = {
  login: 'octocat', id: 1, name: 'The Octocat', expiresAt: '2030-01-01T00:00:00Z',
};

const captured = vi.hoisted(() => ({ view: null as ManuscriptViewProps | null, boom: false }));
const conflict = vi.hoisted(() => ({
  file: null as { path: string } | null,
  evaluated: [] as string[],
}));

vi.mock('./conflicts/ConflictFileView', () => {
  conflict.evaluated.push('conflict-view');
  return {
    ConflictFileView: ({ path }: { path: string }) => (
      <div data-testid="conflict-file-view">{path}</div>
    ),
  };
});

vi.mock('./conflicts/preload-conflict-view', async (importOriginal) => {
  const actual = await importOriginal<typeof import('./conflicts/preload-conflict-view')>();
  return { ...actual, preloadConflictFileView: vi.fn(actual.preloadConflictFileView) };
});

vi.mock('../conflicts/conflict-context', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../conflicts/conflict-context')>();
  return {
    ...actual,
    useFileConflict: (path: string) => ({ ...actual.useFileConflict(path), file: conflict.file }),
  };
});

vi.mock('./ManuscriptEditor', () => ({
  ManuscriptEditor: ({ defaultValue, path }: { defaultValue: string; path: string }) => (
    <div data-testid="manuscript-editor">
      {path}:{defaultValue}
    </div>
  ),
}));

vi.mock('./ManuscriptView', () => ({
  ManuscriptView: (props: ManuscriptViewProps) => {
    captured.view = props;
    if (captured.boom) throw new Error('block editor exploded');
    return <div data-testid="manuscript-view">{props.dir}</div>;
  },
}));

vi.mock('../github/bff-client', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../github/bff-client')>();
  return {
    ...actual,
    getRepoPermissions: vi.fn(async () => ({
      push: true,
      installed: true,
      defaultBranch: 'main',
    })),
  };
});

/**
 * Read the ManuscriptView props captured by the last render.
 *
 * @returns Captured props, or null before any manuscript view rendered.
 */
function view(): ManuscriptViewProps | null {
  return captured.view;
}

/**
 * Build EditorArea props over a fresh in-memory workspace.
 *
 * @param overrides - Props to replace on the defaults.
 * @returns Complete EditorArea props.
 */
function props(overrides: Partial<EditorAreaProps> = {}): EditorAreaProps {
  return {
    workspace: new MemoryWorkspace(),
    activePath: 'manuscripts/paper/article.qmd',
    isDir: false,
    file: null,
    projectId: 'project-1',
    onSaveStatusChange: vi.fn(),
    formattingToolbar: false,
    openFile: vi.fn(),
    ...overrides,
  };
}

/**
 * Render EditorArea for the manuscript directory, optionally overriding props.
 *
 * @param overrides - Props to replace on the defaults.
 */
function renderDir(overrides: Partial<EditorAreaProps> = {}): void {
  captured.view = null;
  render(
    <EditorArea
      {...props({ activePath: 'manuscripts/paper', isDir: true, ...overrides })}
    />,
  );
}

describe('EditorArea', () => {
  it('renders ManuscriptEditor with the file text once its lazy chunk resolves', async () => {
    render(
      <EditorArea
        {...props({
          file: { path: 'manuscripts/paper/article.qmd', text: '# Loaded body' },
        })}
      />,
    );

    expect(screen.queryByTestId('manuscript-editor')).toBeNull();
    const editor = await screen.findByTestId('manuscript-editor');
    expect(editor.textContent).toBe('manuscripts/paper/article.qmd:# Loaded body');
  });

  it('renders ManuscriptView synchronously without loading ManuscriptEditor', () => {
    renderDir();

    expect(screen.getByTestId('manuscript-view').textContent).toBe('manuscripts/paper');
    expect(screen.queryByTestId('manuscript-editor')).toBeNull();
  });
});

describe('EditorArea pending merge', () => {
  it('preloads the conflict view before rendering the merge pane', async () => {
    expect(conflict.evaluated).toEqual([]);
    const { preloadConflictFileView } = await import(
      './conflicts/preload-conflict-view'
    );

    await preloadConflictFileView();

    expect(conflict.evaluated).toContain('conflict-view');
  });

  it('prefetches the conflict view and renders it for the active path', async () => {
    conflict.file = { path: 'manuscripts/paper/article.qmd' };
    const { preloadConflictFileView } = await import(
      './conflicts/preload-conflict-view'
    );
    vi.mocked(preloadConflictFileView).mockClear();
    try {
      render(
        <EditorArea
          {...props({
            file: { path: 'manuscripts/paper/article.qmd', text: '# body' },
          })}
        />,
      );

      expect(preloadConflictFileView).toHaveBeenCalledTimes(1);
      const pane = await screen.findByTestId('conflict-file-view');
      expect(pane.textContent).toBe('manuscripts/paper/article.qmd');
    } finally {
      conflict.file = null;
    }
  });
});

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

describe('EditorArea merge bar', () => {
  it('renders the merge bar inside a ConflictProvider with a pending session', () => {
    render(
      <ConflictProvider session={pendingSession()}>
        <EditorArea {...props({ activePath: 'notes.yml' })} />
      </ConflictProvider>,
    );

    expect(screen.getByText('Merging changes from GitHub')).toBeTruthy();
  });

  it('renders no merge bar without a pending session', () => {
    render(
      <ConflictProvider session={null}>
        <EditorArea {...props({ activePath: 'notes.yml' })} />
      </ConflictProvider>,
    );

    expect(screen.queryByText('Merging changes from GitHub')).toBeNull();
  });
});

describe('EditorArea review wiring', () => {
  it('passes the resolved login, canPush, base and project scope to ManuscriptView', async () => {
    renderDir({ source: GITHUB, session: SESSION });

    await waitFor(() => expect(view()?.reviewCanPush).toBe(true));
    expect(view()?.reviewLogin).toBe('octocat');
    expect(view()?.reviewBase).toBe('abc123');
    expect(view()?.reviewScope).toBe('project-1');
  });

  it('forwards the review round count reporter to ManuscriptView', () => {
    const onReviewRoundCountChange = vi.fn();
    renderDir({ onReviewRoundCountChange });

    expect(view()?.onReviewRoundCountChange).toBe(onReviewRoundCountChange);
  });

  it('uses workspace draft storage for local projects', async () => {
    const workspace = new MemoryWorkspace();
    renderDir({ workspace });

    await view()?.reviewStorage?.set('ignored-key', '{"items":[]}');

    expect(await workspace.readFile('manuscripts/paper/_review/.draft.json')).toBe(
      '{"items":[]}',
    );
  });

  it('uses browser storage for GitHub projects', async () => {
    window.localStorage.clear();
    const workspace = new MemoryWorkspace();
    renderDir({ workspace, source: GITHUB, session: SESSION });

    await waitFor(() => expect(view()?.reviewStorage).toBeDefined());
    await view()?.reviewStorage?.set(
      'review-draft:project-1:manuscripts/paper',
      '{"items":[]}',
    );

    expect(
      window.localStorage.getItem('review-draft:project-1:manuscripts/paper'),
    ).toBe('{"items":[]}');
    expect(await workspace.listAll()).toEqual([]);
  });
});

describe('EditorArea error boundary', () => {
  afterEach(() => {
    captured.boom = false;
    vi.restoreAllMocks();
  });

  it('renders the notice instead of a blank region when the body throws', () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    captured.boom = true;

    renderDir();

    expect(screen.getByRole('alert')).toBeTruthy();
    expect(screen.queryByTestId('manuscript-view')).toBeNull();
  });

  it('renders the body again when the active path changes', () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    captured.boom = true;
    const { rerender } = render(
      <EditorArea {...props({ activePath: 'manuscripts/paper', isDir: true })} />,
    );
    expect(screen.getByRole('alert')).toBeTruthy();

    captured.boom = false;
    rerender(<EditorArea {...props({ activePath: 'manuscripts/other', isDir: true })} />);

    expect(screen.getByTestId('manuscript-view').textContent).toBe('manuscripts/other');
    expect(screen.queryByRole('alert')).toBeNull();
  });
});
