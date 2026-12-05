// @vitest-environment jsdom
/**
 * BlockHeader tests: the level-1 warning badge driven by reportLoadedBody
 * and the inline title rename wired to useBlocks().setTitle — editing the
 * header title and saving rewrites only the heading title in the block
 * file while the anchor and file name stay unchanged. Pure render — no
 * Milkdown mount.
 */
import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, renderHook, screen, waitFor } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { MemoryWorkspace } from '@opendraft/workspace';
import { createMemoryDraftStorage } from '../review/draft-store';
import { ReviewProvider, useReviewContext } from '../review/review-context';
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

/** Folded review threads rendered for assertions inside a provider. */
function ThreadsProbe() {
  const review = useReviewContext();
  return (
    <ul data-testid="threads-probe" data-loading={String(review.loading)}>
      {review.threads.map((thread) => (
        <li
          key={thread.id}
          data-testid="threads-probe-item"
          data-file={thread.file}
          data-start={thread.start}
          data-end={thread.end}
          data-exact={thread.exact}
        >
          {thread.comment}
        </li>
      ))}
    </ul>
  );
}

/**
 * Render the header inside a review provider over a fresh workspace.
 *
 * @returns The render result and the workspace backing the provider.
 */
function renderReviewHeader() {
  const ws = new MemoryWorkspace();
  const result = render(
    <ReviewProvider
      workspace={ws}
      manuscriptDir={DIR}
      login="budi"
      canPush={false}
      storage={createMemoryDraftStorage()}
      base={BASE}
    >
      <BlockHeader
        short="methods"
        title="Methods"
        collapsed={false}
        onToggle={vi.fn()}
        wordCount={42}
        saveStatus="saved"
      />
      <ThreadsProbe />
    </ReviewProvider>,
  );
  return { ...result, ws };
}

describe('BlockHeader section comment', () => {
  it('shows no section Comment button outside a ReviewProvider', () => {
    renderHeader('methods');

    expect(screen.queryByRole('button', { name: 'Comment on section' })).not.toBeInTheDocument();
  });

  it('shows a MessageSquarePlus section Comment button inside a ReviewProvider', () => {
    renderReviewHeader();

    const button = screen.getByRole('button', { name: 'Comment on section' });
    expect(button.querySelector('svg.lucide-message-square-plus')).toBeInTheDocument();
  });

  it('adds a section comment with the block file only and no start, end or exact', async () => {
    renderReviewHeader();
    await waitFor(() => {
      expect(screen.getByTestId('threads-probe')).toHaveAttribute('data-loading', 'false');
    });

    fireEvent.click(screen.getByRole('button', { name: 'Comment on section' }));
    const composer = await screen.findByTestId('review-composer');
    expect(composer).toBeInTheDocument();

    fireEvent.change(screen.getByTestId('composer-comment'), {
      target: { value: 'This whole section needs work.' },
    });
    fireEvent.click(screen.getByTestId('composer-add'));

    const item = await screen.findByTestId('threads-probe-item');
    expect(item).toHaveAttribute('data-file', 'blocks/_methods.qmd');
    expect(item).not.toHaveAttribute('data-start');
    expect(item).not.toHaveAttribute('data-end');
    expect(item).not.toHaveAttribute('data-exact');
    expect(item).toHaveTextContent('This whole section needs work.');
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
