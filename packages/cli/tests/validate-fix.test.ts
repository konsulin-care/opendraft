import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { addBlock, scaffoldProject } from '@opendraft/manuscript';
import type { ProtocolBlock } from '@opendraft/manuscript';
import { NodeFsWorkspace } from '@opendraft/workspace/node';
import { runCommand } from '../src/index.js';

/** Protocol block accepted by the opendraft.yml schema. */
const PROTOCOL: ProtocolBlock = {
  name: 'opendraft',
  version: 'e849ba8a46528d523d5f3d18f5f0171853f13030',
  repository: 'https://github.com/konsulin-care/opendraft',
  commit: 'e849ba8a46528d523d5f3d18f5f0171853f13030',
};

/** Manuscript directory written by the scaffold for id `demo`. */
const MANUSCRIPT_DIR = 'manuscripts/demo';

let dir: string;

/**
 * Run `validate <dir> --offline` with console output captured.
 *
 * @param extra - Additional flags appended after the default ones.
 * @returns Exit code plus the combined printed output.
 */
async function runValidate(extra: string[] = []): Promise<{ code: number; output: string }> {
  const lines: string[] = [];
  const capture = (...data: unknown[]): void => {
    lines.push(data.map(String).join(' '));
  };
  const spies = [
    vi.spyOn(console, 'log').mockImplementation(capture),
    vi.spyOn(console, 'error').mockImplementation(capture),
    vi.spyOn(console, 'warn').mockImplementation(capture),
  ];
  try {
    const code = await runCommand(['validate', dir, '--offline', ...extra]);
    return { code, output: lines.join('\n') };
  } finally {
    for (const spy of spies) spy.mockRestore();
  }
}

/**
 * Scaffold a project with one prefixed `_intro.qmd` block included.
 *
 * @returns Workspace adapter rooted at the temp directory.
 */
async function projectWithIntro(): Promise<NodeFsWorkspace> {
  const ws = new NodeFsWorkspace(dir);
  await scaffoldProject(ws, { manuscriptId: 'demo', protocol: PROTOCOL });
  await addBlock(ws, MANUSCRIPT_DIR, 0, {
    title: 'Introduction',
    short: 'intro',
    role: 'introduction',
  });
  return ws;
}

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'opendraft-cli-fix-'));
});

afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

describe('runCli — validate --fix headings', () => {
  it('rewrites a block heading anchor to the canonical sec anchor and the next validate exits 0', async () => {
    const ws = await projectWithIntro();
    const blockPath = `${MANUSCRIPT_DIR}/blocks/_intro.qmd`;
    await ws.writeFile(blockPath, '# Introduction {#sec-wrong .deo-introduction}\n');

    const fixed = await runValidate(['--fix']);

    expect(fixed.code).toBe(0);
    expect(readFileSync(join(dir, blockPath), 'utf8')).toContain('{#sec-intro .deo-introduction}');
    const next = await runValidate();
    expect(next.code).toBe(0);
  });
});

describe('runCli — validate --fix includes', () => {
  it("rewrites a legacy '{{< include _intro.qmd >}}' line to the canonical 'blocks/_intro.qmd' form", async () => {
    const ws = await projectWithIntro();
    const articlePath = `${MANUSCRIPT_DIR}/article.qmd`;
    const article = (await ws.readFile(articlePath)) ?? '';
    await ws.writeFile(
      articlePath,
      article.replace('{{< include blocks/_intro.qmd >}}', '{{< include _intro.qmd >}}'),
    );

    const fixed = await runValidate(['--fix']);

    expect(fixed.code).toBe(0);
    expect(readFileSync(join(dir, articlePath), 'utf8')).toContain(
      '{{< include blocks/_intro.qmd >}}',
    );
    expect(readFileSync(join(dir, articlePath), 'utf8')).not.toContain(
      '{{< include _intro.qmd >}}',
    );
    const next = await runValidate();
    expect(next.code).toBe(0);
  });
});

describe('runCli — validate --fix non-fixable findings', () => {
  it('leaves a non-fixable finding in place and exits 1', async () => {
    await projectWithIntro();
    const config = 'protocol:\n  name: opendraft\n';
    writeFileSync(join(dir, 'opendraft.yml'), config);

    const fixed = await runValidate(['--fix']);

    expect(fixed.code).toBe(1);
    expect(fixed.output).toContain('OD101');
    expect(readFileSync(join(dir, 'opendraft.yml'), 'utf8')).toBe(config);
  });
});
