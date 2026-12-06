// @vitest-environment jsdom
/**
 * ManuscriptView tests: toolbar placement outside the scroll container, the
 * shared reading column, the empty-state preset picker, the always-visible
 * '+ Add section' button, and the virtual-keyboard bar.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { MemoryWorkspace } from '@opendraft/workspace';
import type { WorkspaceAdapter } from '@opendraft/workspace';
import { setEditorMode } from '../review/editor-mode';
import { ManuscriptView } from './ManuscriptView';

/** Gate controlling when the lazy block-editor module resolves. */
const blockEditorGate = vi.hoisted(() => ({ pending: null as Promise<void> | null }));

/** Original viewport descriptors restored after each test. */
const originalDescriptors: Record<string, PropertyDescriptor | undefined> = {
  innerHeight: Object.getOwnPropertyDescriptor(window, 'innerHeight'),
  visualViewport: Object.getOwnPropertyDescriptor(window, 'visualViewport'),
  matchMedia: Object.getOwnPropertyDescriptor(window, 'matchMedia'),
};
afterEach(() => {
  setEditorMode('editing');
  vi.unstubAllGlobals();
  for (const [key, descriptor] of Object.entries(originalDescriptors)) {
    if (descriptor) {
      Object.defineProperty(window, key, descriptor);
    } else {
      Reflect.deleteProperty(window, key);
    }
  }
});

/** Stub `window.matchMedia` so `(pointer: coarse)` matches or not. */
function stubMatchMedia(coarse: boolean): void {
  vi.stubGlobal(
    'matchMedia',
    vi.fn((query: string) => ({
      matches: coarse && query === '(pointer: coarse)', media: query, onchange: null,
      addEventListener: vi.fn(), removeEventListener: vi.fn(),
      addListener: vi.fn(), removeListener: vi.fn(), dispatchEvent: vi.fn(),
    })),
  );
}

/** Stub `window.visualViewport` with a fixed height. */
function stubVisualViewport(height: number): void {
  const viewport = {
    height, width: 390, offsetTop: 0, offsetLeft: 0, scale: 1,
    addEventListener: vi.fn(), removeEventListener: vi.fn(),
  };
  Object.defineProperty(window, 'visualViewport', { value: viewport, configurable: true });
}

/** Stub `window.innerHeight` to a fixed value. */
function stubInnerHeight(value: number): void {
  Object.defineProperty(window, 'innerHeight', { value, configurable: true, writable: true });
}
vi.mock('../block-editor/BlockEditor', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../block-editor/BlockEditor')>();
  if (blockEditorGate.pending) await blockEditorGate.pending;
  return actual;
});

/** Manuscript directory used by every fixture. */
const DIR = 'manuscripts/x';

/** Project key scoping the persisted panel state. */
const PROJECT = 'proj-view';

/** Assembly with no includes — the empty manuscript fixture. */
const EMPTY_ARTICLE = '---\nmetadata-files:\n- _author.yml\n---\n\n::: {#refs}\n:::\n';

/** DEO preset chips the empty-state picker must render. */
const PRESETS = ['Introduction', 'Methods', 'Results', 'Discussion', 'Conclusion'];

/**
 * Build an assembly listing the given short names in include order.
 *
 * @param shorts - Block short names in include order.
 * @returns article.qmd text with front matter and a refs fence.
 */
function articleWith(...shorts: string[]): string {
  const includes = shorts.map((short) => `{{< include blocks/_${short}.qmd >}}`).join('\n\n');
  return `---\nmetadata-files:\n- _author.yml\n---\n\n${includes}\n\n::: {#refs}\n:::\n`;
}

/**
 * Build canonical block file text.
 *
 * @param short - Block short name used for the anchor.
 * @param title - Heading title.
 * @returns Block file text opening with a canonical heading.
 */
function blockFile(short: string, title: string): string {
  return `# ${title} {#sec-${short} .deo-section}\n`;
}

/** Intro-only manuscript fixture files. */
const INTRO_FILES: Record<string, string> = {
  [`${DIR}/article.qmd`]: articleWith('intro'),
  [`${DIR}/blocks/_intro.qmd`]: blockFile('intro', 'Introduction'),
};

/**
 * Render the view over a freshly seeded workspace.
 *
 * @param files - Repo-relative paths mapped to file contents.
 * @param readOnly - Whether to render the reader (read-only) surface.
 * @returns The workspace the rendered view reads.
 */
async function renderView(
  files: Record<string, string>,
  readOnly = false,
): Promise<WorkspaceAdapter> {
  const ws = new MemoryWorkspace();
  for (const [path, content] of Object.entries(files)) await ws.writeFile(path, content);
  render(<ManuscriptView workspace={ws} dir={DIR} projectKey={PROJECT} readOnly={readOnly} />);
  return ws;
}

describe('ManuscriptView lazy chunks', () => {
  it('renders the block-editor skeleton while the block-editor chunk is pending', async () => {
    let release!: () => void;
    blockEditorGate.pending = new Promise<void>((resolve) => {
      release = resolve;
    });
    try {
      const ws = new MemoryWorkspace();
      for (const [path, content] of Object.entries(INTRO_FILES)) await ws.writeFile(path, content);
      render(<ManuscriptView workspace={ws} dir={DIR} projectKey={PROJECT} />);
      expect(await screen.findByTestId('block-editor-skeleton')).toBeInTheDocument();
      release();
      expect(
        await screen.findByRole('button', { name: '+ Add section' }, { timeout: 10000 }),
      ).toBeInTheDocument();
    } finally {
      release();
      blockEditorGate.pending = null;
    }
  }, 20000);
});

describe('ManuscriptView metadata panel placement', () => {
  it('renders the metadata panel and the block editor list in the same reading column', async () => {
    await renderView({
      [`${DIR}/article.qmd`]: articleWith('intro', 'methods'),
      [`${DIR}/blocks/_intro.qmd`]: blockFile('intro', 'Introduction'),
      [`${DIR}/blocks/_methods.qmd`]: blockFile('methods', 'Methods'),
    });
    const panel = await screen.findByTestId('metadata-panel');
    const headings = await screen.findAllByTestId('block-title');
    // The panel section precedes every block heading in document order.
    const follows = panel.compareDocumentPosition(headings[0]) & Node.DOCUMENT_POSITION_FOLLOWING;
    expect(follows).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
    // The metadata panel and the block editor list share one .reading-column.
    const column = panel.closest('.reading-column');
    expect(column).not.toBeNull();
    expect(headings[0].closest('.reading-column')).toBe(column);
    // The column lives in the surface's overflow-auto scroll container.
    const surface = screen.getByTestId('manuscript-view');
    // Toolbar first, then the wrapper holding the scroll container.
    expect(surface.children.length).toBeGreaterThanOrEqual(2);
    expect(surface.children[0].contains(panel)).toBe(false);
    const wrapper = surface.children[1] as HTMLDivElement;
    expect(wrapper.style.position).toBe('relative');
    const scrollContainer = wrapper.children[0] as HTMLDivElement;
    expect(scrollContainer.style.overflow).toBe('auto');
    expect(scrollContainer.contains(column)).toBe(true);
  });
});

describe('ManuscriptView toolbar placement', () => {
  it('renders the formatting toolbar as the first child, outside the scroll container', async () => {
    await renderView(INTRO_FILES);
    const surface = screen.getByTestId('manuscript-view');
    const toolbar = await screen.findByRole('toolbar', { name: 'Formatting' });
    // The toolbar is the surface's first child, never inside the scroller,
    // so scrolling the reading column never hides it.
    expect(surface.children[0].contains(toolbar)).toBe(true);
    const wrapper = surface.children[1] as HTMLDivElement;
    expect(wrapper.style.position).toBe('relative');
    expect(wrapper.contains(toolbar)).toBe(false);
    const scrollContainer = wrapper.children[0] as HTMLDivElement;
    expect(scrollContainer.style.overflow).toBe('auto');
    expect(scrollContainer.contains(toolbar)).toBe(false);
    // The scroll container still holds the reading column content.
    const panel = await screen.findByTestId('metadata-panel');
    expect(scrollContainer.contains(panel)).toBe(true);
  });
});

describe('ManuscriptView empty state', () => {
  it('shows the empty-state preset picker when article.qmd has no blocks', async () => {
    await renderView({ [`${DIR}/article.qmd`]: EMPTY_ARTICLE });
    for (const name of PRESETS) {
      expect(await screen.findByRole('button', { name })).toBeInTheDocument();
    }
    expect(screen.queryByRole('button', { name: '+ Add section' })).toBeNull();
  });
});

describe('ManuscriptView formatting toolbar', () => {
  it("renders the formatting toolbar even when localStorage 'opendraft:prefs' stores formattingToolbar false", async () => {
    localStorage.setItem(
      'opendraft:prefs',
      JSON.stringify({ v: 2, formattingToolbar: false }),
    );
    try {
      await renderView(INTRO_FILES);
      expect(
        await screen.findByRole('toolbar', { name: 'Formatting' }),
      ).toBeInTheDocument();
    } finally {
      localStorage.clear();
    }
  });
});

describe('ManuscriptView add section button', () => {
  it("shows an always-visible '+ Add section' without hover classes", async () => {
    await renderView(INTRO_FILES);
    const add = await screen.findByRole('button', { name: '+ Add section' });
    expect(add.className).not.toContain('opacity-0');
    expect(add.className).not.toContain('hidden');
    // Hover insert points remain before each block, none trailing the list.
    expect(screen.getAllByRole('button', { name: 'Insert block here' })).toHaveLength(1);
  });
});

describe('ManuscriptView virtual keyboard', () => {
  it('shows the keyboard bar at the visual-viewport offset instead of the formatting toolbar', async () => {
    stubInnerHeight(800);
    stubMatchMedia(true);
    stubVisualViewport(500);
    await renderView(INTRO_FILES);
    const keyboardBar = await screen.findByRole('toolbar', { name: 'Keyboard bar' });
    expect(keyboardBar.style.bottom).toBe('300px');
    expect(screen.queryByRole('toolbar', { name: 'Formatting' })).toBeNull();
  });
});

describe('ManuscriptView reader virtual keyboard', () => {
  it('renders the reader keyboard bar in Suggesting mode and never the formatting toolbar', async () => {
    stubInnerHeight(800);
    stubMatchMedia(true);
    stubVisualViewport(500);
    setEditorMode('suggesting');
    await renderView(INTRO_FILES, true);
    const keyboardBar = await screen.findByRole('toolbar', { name: 'Keyboard bar' });
    expect(keyboardBar.style.bottom).toBe('300px');
    expect(screen.queryByRole('toolbar', { name: 'Formatting' })).toBeNull();
    // The reader variant omits Undo and Redo.
    expect(screen.queryByRole('button', { name: 'Undo' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Redo' })).toBeNull();
  });
});
describe('ManuscriptView read-only mode', () => {
  it('renders no editor toolbars and shows ReaderMetadata instead of the metadata panel', async () => {
    await renderView(
      {
        [`${DIR}/article.qmd`]: articleWith('intro'),
        [`${DIR}/blocks/_intro.qmd`]: blockFile('intro', 'Introduction'),
        [`${DIR}/_frontmatter.yml`]: 'title: "Reader Title"\nkeywords: [ocean]\n',
      },
      true,
    );

    expect(screen.queryByRole('toolbar', { name: 'Formatting' })).toBeNull();
    expect(screen.queryByTestId('metadata-panel')).toBeNull();
    expect(await screen.findByRole('heading', { name: 'Reader Title' })).toBeInTheDocument();
    expect(await screen.findByRole('heading', { name: 'Introduction' })).toBeInTheDocument();
  });

  it('renders blocks without add-block controls, while the default view is unchanged', async () => {
    const files = INTRO_FILES;
    const ws = new MemoryWorkspace();
    for (const [path, content] of Object.entries(files)) await ws.writeFile(path, content);
    const readOnlyView = render(
      <ManuscriptView workspace={ws} dir={DIR} projectKey={PROJECT} readOnly />,
    );
    expect(await screen.findByRole('heading', { name: 'Introduction' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: '+ Add section' })).toBeNull();
    expect(screen.queryAllByRole('button', { name: 'Insert block here' })).toHaveLength(0);
    readOnlyView.unmount();
    await renderView(files);
    expect(await screen.findByRole('button', { name: '+ Add section' })).toBeInTheDocument();
    expect(screen.getAllByRole('button', { name: 'Insert block here' })).toHaveLength(1);
  });
});
