import { describe, expect, it } from 'vitest';
import { MemoryWorkspace } from '@opendraft/workspace';
import { addBlock, deleteBlock } from '../src/blocks';

const DIR = 'manuscripts/demo';
const ARTICLE = `${DIR}/article.qmd`;
const BLOCKS = `${DIR}/blocks`;

const HEADER = '---\nmetadata-files:\n- _author.yml\n---\n\n';

function blockFile(title: string, short: string): string {
  return `# ${title} {#sec-${short} .doco-section}\n`;
}

async function setup(files: Record<string, string>): Promise<MemoryWorkspace> {
  const ws = new MemoryWorkspace();
  for (const [path, content] of Object.entries(files)) {
    await ws.writeFile(path, content);
  }
  return ws;
}

function includes(...shorts: string[]): string {
  return shorts
    .map((short) => `{{< include blocks/_${short}.qmd >}}`)
    .join('\n\n');
}

describe('deleteBlock include spacing', () => {
  it('leaves one blank line before ::: {#refs} when deleting the last include', async () => {
    const ws = await setup({
      [ARTICLE]: `${HEADER}${includes('intro', 'methods')}\n\n::: {#refs}\n:::\n`,
      [`${BLOCKS}/_intro.qmd`]: blockFile('Intro', 'intro'),
      [`${BLOCKS}/_methods.qmd`]: blockFile('Methods', 'methods'),
    });

    await deleteBlock(ws, DIR, 'methods');

    expect(await ws.readFile(ARTICLE)).toBe(
      `${HEADER}${includes('intro')}\n\n::: {#refs}\n:::\n`,
    );
  });

  it('leaves one blank line between neighbours when deleting a middle include', async () => {
    const ws = await setup({
      [ARTICLE]: `${HEADER}${includes('intro', 'methods', 'results')}\n\n::: {#refs}\n:::\n`,
      [`${BLOCKS}/_intro.qmd`]: blockFile('Intro', 'intro'),
      [`${BLOCKS}/_methods.qmd`]: blockFile('Methods', 'methods'),
      [`${BLOCKS}/_results.qmd`]: blockFile('Results', 'results'),
    });

    await deleteBlock(ws, DIR, 'methods');

    expect(await ws.readFile(ARTICLE)).toBe(
      `${HEADER}${includes('intro', 'results')}\n\n::: {#refs}\n:::\n`,
    );
  });
});

describe('addBlock include spacing', () => {
  it('restores the original article.qmd when the last block is deleted and re-added', async () => {
    const article = `${HEADER}${includes('intro', 'methods', 'discussion')}\n\n::: {#refs}\n:::\n`;
    const ws = await setup({
      [ARTICLE]: article,
      [`${BLOCKS}/_intro.qmd`]: blockFile('Intro', 'intro'),
      [`${BLOCKS}/_methods.qmd`]: blockFile('Methods', 'methods'),
      [`${BLOCKS}/_discussion.qmd`]: blockFile('Discussion', 'discussion'),
    });

    await deleteBlock(ws, DIR, 'discussion');
    await addBlock(ws, DIR, 2, { title: 'Discussion', short: 'discussion' });

    expect(await ws.readFile(ARTICLE)).toBe(article);
  });

  it('collapses double blank lines before ::: {#refs} and leaves header and footer alone', async () => {
    const header = '---\nmetadata-files:\n- _author.yml\n\n\ntitle: Draft\n---\n\n\n';
    const footer = '\n\n\n## Appendix\n\n\nTail\n';
    const ws = await setup({
      [ARTICLE]: `${header}${includes('intro')}\n\n\n::: {#refs}\n:::\n${footer}`,
      [`${BLOCKS}/_intro.qmd`]: blockFile('Intro', 'intro'),
    });

    await addBlock(ws, DIR, 1, { title: 'Methods', short: 'methods' });

    expect(await ws.readFile(ARTICLE)).toBe(
      `${header}${includes('intro', 'methods')}\n\n::: {#refs}\n:::\n${footer}`,
    );
  });
});
