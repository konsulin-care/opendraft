import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { getMarkdown } from '@milkdown/kit/utils';
import { MemoryWorkspace } from '@opendraft/workspace';
import { createCrepeConfig } from './crepe-config';

/**
 * Stand-in IntersectionObserver that reports every observed element as
 * intersecting on the next frame, so lazily mounted editors mount.
 */
class FakeIntersectionObserver implements IntersectionObserver {
  readonly root: Element | Document | null = null;
  readonly rootMargin = '0px';
  readonly scrollMargin = '0px';
  readonly thresholds: ReadonlyArray<number> = [0];
  private readonly callback: IntersectionObserverCallback;
  private readonly targets: Element[] = [];

  constructor(callback: IntersectionObserverCallback) {
    this.callback = callback;
  }

  observe(target: Element): void {
    this.targets.push(target);
    const entry = { target, isIntersecting: true } as IntersectionObserverEntry;
    queueMicrotask(() => this.callback([entry], this));
  }

  unobserve(target: Element): void {
    const index = this.targets.indexOf(target);
    if (index >= 0) this.targets.splice(index, 1);
  }

  disconnect(): void {
    this.targets.length = 0;
  }

  takeRecords(): IntersectionObserverEntry[] {
    return [];
  }
}

beforeEach(() => {
  vi.stubGlobal('IntersectionObserver', FakeIntersectionObserver);
});

afterEach(() => {
  vi.unstubAllGlobals();
});

/**
 * Mount a Crepe instance configured the way a block body is (same
 * `createCrepeConfig` path) seeded with the given source, then
 * serialize its document back to markdown.
 *
 * @param body - Block body markdown seeded into the editor.
 * @returns The serializer output for the seeded document.
 */
async function serializeBody(body: string): Promise<string> {
  const root = document.createElement('div');
  document.body.appendChild(root);
  const crepe = createCrepeConfig({
    root,
    defaultValue: body,
    workspace: new MemoryWorkspace(),
    onStateChangeRef: { current: () => undefined },
  });
  await crepe.create();
  try {
    return crepe.editor.action(getMarkdown());
  } finally {
    crepe.destroy();
    root.remove();
  }
}

/** Compare ignoring trailing newlines (contract: modulo one trailing newline). */
function normalized(text: string): string {
  return text.replace(/\n+$/, '');
}

describe('createCrepeConfig — round-trip fidelity', () => {
  it('serializes a thematic break and an ordered list unchanged', async () => {
    const input = ['---', '', '1. First', '2. Second', ''].join('\n');
    const markdown = await serializeBody(input);
    expect(normalized(markdown)).toBe(normalized(input));
  });

  it('serializes Pandoc inline syntax without added backslash escapes', async () => {
    const input = [
      'A [marked]{.mark} span, an image ![cap](f.png){#fig-a width=50%},',
      'an inline note ^[inline note], a shortcode {{< include _x.qmd >}},',
      'math $x_1$, and a cross-reference Fig.~1.',
      '',
    ].join('\n');
    const markdown = await serializeBody(input);
    expect(markdown).not.toContain('\\[');
    expect(markdown).not.toContain('\\]');
    expect(markdown).not.toContain('\\{');
    expect(markdown).not.toContain('\\}');
    expect(markdown).not.toContain('\\~');
    expect(markdown).not.toContain('\\_');
    expect(markdown).not.toContain('\\#');
  });

  it('serializes a mixed Quarto corpus to identical output twice', async () => {
    const input = [
      '---',
      '',
      '1. First',
      '2. Second',
      '',
      'A [marked]{.mark} span and an image ![cap](f.png){#fig-a width=50%}.',
      '',
      'An inline note ^[inline note] and a shortcode {{< include _x.qmd >}}.',
      '',
      'Math $x_1$ and Fig.~1.',
      '',
    ].join('\n');
    const first = await serializeBody(input);
    const second = await serializeBody(input);
    expect(second).toBe(first);
    expect(normalized(first)).toBe(normalized(input));
  });
});
