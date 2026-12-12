// @vitest-environment jsdom
/**
 * BlockHeader tests: level-1 warning badge, title rename, reference chip
 * removal, section comment and title typography. Pure render — no Milkdown
 * mount.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, renderHook, screen, waitFor } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { MemoryWorkspace } from '@opendraft/workspace';
import type { ConflictHunk } from '@opendraft/manuscript';
import { ConflictProvider } from '../conflicts/conflict-context';
import type { ConflictSession } from '../conflicts/session-store';
import { createMemoryDraftStorage } from '../review/draft-store';
import { ReviewProvider } from '../review/review-context';
import {
  open as reviewSidebarOpen,
  pendingComment,
  resetReviewSidebar,
} from '../review/review-sidebar-store';
import { BlockHeader, reportLoadedBody } from './BlockHeader';
import type { BlockHeaderProps } from './BlockHeader';
import { useBlocks } from './use-blocks';

/** Manuscript directory used by the rename fixture. */
const DIR = 'manuscripts/demo';

/** Base commit SHA shared by review fixtures. */
const BASE = 'a'.repeat(40);

/**
 * Render the header with fixture props for a block.
 *
 * @param short - Block short name the header belongs to.
 * @param overrides - Prop values replacing the fixture defaults.
 * @returns The render result.
 */
function renderHeader(short: string, overrides: Partial<BlockHeaderProps> = {}) {
  const props: BlockHeaderProps = {
    short,
    title: 'Methods',
    collapsed: false,
    onToggle: vi.fn(),
    wordCount: 42,
    saveStatus: 'saved',
    ...overrides,
  };
  return render(<BlockHeader {...props} />);
}
describe('BlockHeader conflict badge', () => {
  const PATH = `${DIR}/blocks/_methods.qmd`;
  const HUNK: ConflictHunk = {
    id: 'methods-hunk',
    path: PATH,
    base: 'Original.',
    local: 'Mine.',
    remote: 'Theirs.',
  };
  const session: ConflictSession = {
    kind: 'save',
    baseSha: 'base',
    localSha: 'local',
    remoteSha: 'remote',
    branch: 'draft',
    merge: { deleted: [], files: [{ path: PATH, segments: [{ kind: 'conflict', hunk: HUNK }] }] },
    authors: {},
    createdAt: '2026-01-01T00:00:00.000Z',
  };

  it('shows a conflict badge while the block file has undecided hunks', () => {
    render(
      <ConflictProvider session={session} decisions={{}}>
        <BlockHeader short="methods" title="Methods" collapsed={false} onToggle={vi.fn()} wordCount={42} saveStatus="saved" />
      </ConflictProvider>,
    );

    expect(screen.getByTestId('conflict-badge')).toHaveTextContent('1 conflict');
  });

  it('hides the conflict badge once every hunk of the file is decided', () => {
    render(
      <ConflictProvider session={session} decisions={{ [HUNK.id]: { kind: 'local' } }}>
        <BlockHeader short="methods" title="Methods" collapsed={false} onToggle={vi.fn()} wordCount={42} saveStatus="saved" />
      </ConflictProvider>,
    );

    expect(screen.queryByTestId('conflict-badge')).not.toBeInTheDocument();
  });
});
describe('BlockHeader level-1 warning badge', () => {
  it('renders the badge when the reported body contains a level-1 heading', () => {
    reportLoadedBody('methods', 'Some intro.\n\n# Legacy heading\n\nMore text.');

    renderHeader('methods');

    expect(screen.getByTestId('level-1-warning-badge')).toBeInTheDocument();
  });

  it('leaves the badge absent when the reported body has no level-1 heading', () => {
    reportLoadedBody('methods', 'Some intro.\n\n## Level two heading\n');

    renderHeader('methods');

    expect(screen.queryByTestId('level-1-warning-badge')).not.toBeInTheDocument();
  });
});

describe('BlockHeader reference chip removal', () => {
  it("renders no '@sec-' reference copy button", () => {
    renderHeader('methods');

    expect(screen.queryByRole('button', { name: /Copy @sec-/ })).not.toBeInTheDocument();
    expect(screen.queryByText(/@sec-/)).not.toBeInTheDocument();
  });
});

describe('BlockHeader delete button', () => {
  it("renders a trash-icon 'Delete section' button and no 'Block options' button", () => {
    renderHeader('methods');

    const button = screen.getByRole('button', { name: 'Delete section' });
    expect(button).toBeInTheDocument();
    expect(button.querySelector('svg.lucide-trash-2')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Block options' })).not.toBeInTheDocument();
  });

  it("activates 'Delete section' through the onOverflow handler", () => {
    const onOverflow = vi.fn();
    renderHeader('methods', { onOverflow });

    fireEvent.click(screen.getByRole('button', { name: 'Delete section' }));

    expect(onOverflow).toHaveBeenCalledTimes(1);
  });
});

describe('BlockHeader title rename', () => {
  it('saves the edited title through onTitleSave when the user commits with Enter', () => {
    const onTitleSave = vi.fn();
    renderHeader('intro', { title: 'Introduction', onTitleSave });

    const input = screen.getByTestId('block-title');
    fireEvent.change(input, { target: { value: 'Background' } });
    fireEvent.keyDown(input, { key: 'Enter' });

    expect(onTitleSave).toHaveBeenCalledTimes(1);
    expect(onTitleSave).toHaveBeenCalledWith('Background');
  });

  it('rewrites only the heading title in the block file, leaving anchor and file name unchanged', async () => {
    const ws = new MemoryWorkspace();
    await ws.writeFile(
      `${DIR}/article.qmd`,
      '---\nmetadata-files:\n- _author.yml\n---\n\n{{< include blocks/intro.qmd >}}\n\n::: {#refs}\n:::\n',
    );
    await ws.writeFile(
      `${DIR}/blocks/intro.qmd`,
      '# Introduction {#sec-intro .deo-intro}\n\nBody.\n',
    );
    const hook = renderHook(() => useBlocks(ws, DIR));
    await waitFor(() => expect(hook.result.current.loading).toBe(false));
    const block = hook.result.current.blocks[0];
    render(
      <BlockHeader
        short={block.short}
        title={block.title}
        collapsed={false}
        onToggle={() => undefined}
        wordCount={0}
        saveStatus="saved"
        onTitleSave={(title) => hook.result.current.setTitle(block.short, title)}
      />,
    );

    const input = screen.getByTestId('block-title');
    fireEvent.change(input, { target: { value: 'Background' } });
    fireEvent.keyDown(input, { key: 'Enter' });

    await waitFor(async () => {
      expect(await ws.readFile(`${DIR}/blocks/_intro.qmd`)).toBe(
        '# Background {#sec-intro .deo-intro}\n\nBody.\n',
      );
    });
    expect(await ws.listFiles(`${DIR}/blocks`)).toEqual(['_intro.qmd']);
  });
});

/**
 * Render the header inside a review provider over a fresh workspace.
 *
 * @param readOnly - Whether the provider presents a read-only reader surface.
 * @returns The render result and the workspace backing the provider.
 */
function renderReviewHeader(readOnly = false) {
  const ws = new MemoryWorkspace();
  const result = render(
    <ReviewProvider
      workspace={ws}
      manuscriptDir={DIR}
      login="budi"
      canPush={false}
      storage={createMemoryDraftStorage()}
      base={BASE}
      readOnly={readOnly}
    >
      <BlockHeader
        short="methods"
        title="Methods"
        collapsed={false}
        onToggle={vi.fn()}
        wordCount={42}
        saveStatus="saved"
      />
    </ReviewProvider>,
  );
  return { ...result, ws };
}

describe('BlockHeader section comment', () => {
  beforeEach(resetReviewSidebar);
  afterEach(resetReviewSidebar);

  it('shows no section Comment button outside a ReviewProvider', () => {
    renderHeader('methods');

    expect(screen.queryByRole('button', { name: 'Comment on section' })).not.toBeInTheDocument();
  });

  it('shows a MessageSquarePlus section Comment button inside a ReviewProvider', () => {
    renderReviewHeader();

    const button = screen.getByRole('button', { name: 'Comment on section' });
    expect(button.querySelector('svg.lucide-message-square-plus')).toBeInTheDocument();
  });

  it('adds a section comment with the block file only and no start, end or exact', () => {
    renderReviewHeader();

    fireEvent.click(screen.getByRole('button', { name: 'Comment on section' }));

    expect(pendingComment()).toEqual({
      file: 'blocks/_methods.qmd',
      anchor: null,
      fallback: false,
    });
    expect(reviewSidebarOpen()).toBe(true);
  });

  it('renders no section Comment button on a read-only surface', () => {
    renderReviewHeader(true);

    expect(screen.queryByRole('button', { name: 'Comment on section' })).not.toBeInTheDocument();
  });

  it('renders no inline review composer after the section Comment button is clicked', () => {
    renderReviewHeader();

    expect(screen.queryByTestId('review-composer')).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Comment on section' }));

    expect(screen.queryByTestId('review-composer')).not.toBeInTheDocument();
  });
});

describe('BlockHeader title typography', () => {
  /** Split a class attribute into discrete tokens. */
  const tokens = (element: Element) => element.getAttribute('class')?.split(/\s+/) ?? [];

  it('renders the read-only title larger than a body H2 in the serif title font', () => {
    const { container } = renderHeader('methods');
    const heading = container.querySelector('h1');
    expect(heading).not.toBeNull();
    const classes = tokens(heading as Element);
    expect(classes).toEqual(
      expect.arrayContaining([
        'text-[1.625rem]',
        'sm:text-3xl',
        'font-bold',
        'font-(family-name:--crepe-font-title)',
      ]),
    );
    expect(classes).not.toContain('text-base');
  });

  it('renders the editable title larger than a body H2 in the serif title font', () => {
    renderHeader('methods', { onTitleSave: vi.fn() });
    const classes = tokens(screen.getByTestId('block-title'));
    expect(classes).toEqual(
      expect.arrayContaining([
        'text-[1.625rem]',
        'sm:text-3xl',
        'font-bold',
        'font-(family-name:--crepe-font-title)',
      ]),
    );
    expect(classes).not.toContain('text-sm');
    expect(classes).not.toContain('text-base');
  });
});
