// @vitest-environment jsdom
/**
 * BlockBody Pandoc heading attribute tests: the editor renders the
 * heading title with the parsed id and classes, marks the attribute
 * text as hidden, and serializes the block unchanged.
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { render, waitFor } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { MemoryWorkspace } from '@opendraft/workspace';
import { BlockBody } from './BlockBody';
import {
  DIR,
  installBlockBodyHarness,
  uninstallBlockBodyHarness,
} from './block-body-harness';
import { HEADING_ATTRIBUTE_CLASS } from './heading-attributes';

const BODY =
  '## Results {#sec-results .doco-results .wide}\nBody text.\n';

beforeEach(installBlockBodyHarness);
afterEach(uninstallBlockBodyHarness);

/**
 * Render a block body with the body text under test.
 *
 * @param body - Block body text, the file's leading heading excluded.
 * @returns A promise resolving once the editor API has been wired.
 */
async function mountWithBody(body: string): Promise<{ getMarkdown: () => string }> {
  const ws = new MemoryWorkspace();
  await ws.writeFile(`${DIR}/blocks/_methods.qmd`, body);
  const apis: Array<{ getMarkdown: () => string }> = [];
  render(
    <BlockBody
      ws={ws}
      dir={DIR}
      short="methods"
      title="Methods"
      collapsed={false}
      onEditorReady={(api) => apis.push(api)}
    />,
  );
  await waitFor(() => {
    expect(apis.length).toBeGreaterThan(0);
  }, { timeout: 10000 });
  return apis[apis.length - 1];
}

/**
 * Resolve the rendered heading once the editor has mounted.
 *
 * @returns The ProseMirror heading element.
 */
async function findHeading(): Promise<HTMLElement> {
  let heading: HTMLElement | null = null;
  await waitFor(() => {
    heading = document.querySelector<HTMLElement>(
      '[data-testid="block-body-editor"] .ProseMirror h2',
    );
    expect(heading).not.toBeNull();
  }, { timeout: 10000 });
  return heading as unknown as HTMLElement;
}

describe('BlockBody Pandoc heading attributes', () => {
  it('applies the parsed id and classes and hides the attribute text', async () => {
    await mountWithBody(BODY);
    const heading = await findHeading();
    expect(heading).toHaveAttribute('id', 'sec-results');
    expect(heading).toHaveClass('doco-results');
    expect(heading).toHaveClass('wide');
    expect(heading.textContent).toContain('Results');
    const attributes = heading.querySelector(`.${HEADING_ATTRIBUTE_CLASS}`);
    expect(attributes).not.toBeNull();
    expect(attributes?.textContent).toBe('{#sec-results .doco-results .wide}');
  }, 20000);

  it('serializes the heading attribute block unchanged', async () => {
    const api = await mountWithBody(BODY);
    expect(api.getMarkdown()).toContain(
      '## Results {#sec-results .doco-results .wide}',
    );
  }, 20000);

  it('handles an unnumbered {-} heading without an id or classes', async () => {
    await mountWithBody('## Appendix {-}\nBody text.\n');
    const heading = await findHeading();
    expect(heading.textContent).toContain('Appendix');
    expect(heading.querySelector(`.${HEADING_ATTRIBUTE_CLASS}`)?.textContent).toBe('{-}');
    expect(heading.getAttribute('class') ?? '').not.toContain('wide');
  }, 20000);
});
