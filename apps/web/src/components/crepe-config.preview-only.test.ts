import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MemoryWorkspace } from '@opendraft/workspace';
import { FakeIntersectionObserver } from '../test-setup';
import { createCrepeConfig } from './crepe-config';

/** Mounted Crepe instance and the root element holding its DOM. */
interface Mounted {
  root: HTMLElement;
  crepe: ReturnType<typeof createCrepeConfig>;
}

let mounted: Mounted | null = null;

/** Mount a Crepe instance configured the way a block body is. */
async function mountBody(body: string): Promise<Mounted> {
  const root = document.createElement('div');
  document.body.appendChild(root);
  const crepe = createCrepeConfig({
    root,
    defaultValue: body,
    workspace: new MemoryWorkspace(),
    onStateChangeRef: { current: () => undefined },
  });
  await crepe.create();
  mounted = { root, crepe };
  return mounted;
}

/** A list-table div with a caption, header row and one body row. */
const TABLE_DIV = [
  '::: {#tbl-results .list-table}',
  '',
  'Results caption',
  '',
  '- - Head A',
  '  - Head B',
  '',
  '- - Cell A',
  '  - Cell B',
  ':::',
].join('\n');

/** Find a mounted code block by a marker in its rendered text. */
function findCodeBlock(root: HTMLElement, marker: string): HTMLElement | undefined {
  return Array.from(root.querySelectorAll<HTMLElement>('.milkdown-code-block')).find((block) =>
    block.textContent?.includes(marker),
  );
}

beforeEach(() => {
  vi.stubGlobal('IntersectionObserver', FakeIntersectionObserver);
});

afterEach(() => {
  mounted?.crepe.destroy();
  mounted?.root.remove();
  mounted = null;
  vi.unstubAllGlobals();
});

describe('createCrepeConfig — preview-only code blocks', () => {
  it('hides the source of a list-table block that has a rendered preview', async () => {
    const { root } = await mountBody(TABLE_DIV);

    await vi.waitFor(() => {
      const host = findCodeBlock(root, 'list-table')?.querySelector('.codemirror-host');
      expect(host?.classList.contains('hidden')).toBe(true);
    }, { timeout: 5_000 });

    const block = findCodeBlock(root, 'list-table');
    expect(block?.querySelector('.codemirror-host')?.classList.contains('hidden')).toBe(true);
    const panel = block?.querySelector('.preview-panel');
    expect(panel?.querySelector('table')).not.toBeNull();
    expect(panel?.textContent).toContain('Results caption');
  });

  it('keeps the source editor visible on a plain code block without a preview', async () => {
    const { root } = await mountBody('```python\nprint(1)\n```');

    await vi.waitFor(() => {
      expect(findCodeBlock(root, 'print(1)')).not.toBeUndefined();
    }, { timeout: 5_000 });

    const host = findCodeBlock(root, 'print(1)')?.querySelector('.codemirror-host');
    expect(host).not.toBeNull();
    expect(host?.classList.contains('hidden')).toBe(false);
  });
});
