import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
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

/** Directory of the second manuscript added by the scoping fixtures. */
const SECOND_DIR = 'manuscripts/other';

/** Result of one captured CLI run. */
interface CliRun {
  /** Exit code returned by runCli. */
  code: number;
  /** Everything printed to stdout and stderr. */
  output: string;
}

let dir: string;

/**
 * Run `validate <dir>` with console output captured.
 *
 * @param projectDir - Project root passed to the CLI.
 * @param extra - Additional flags appended after the default ones.
 * @returns Exit code plus the combined printed output.
 */
async function runValidate(projectDir: string, extra: string[] = []): Promise<CliRun> {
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
    const code = await runCommand(['validate', projectDir, '--offline', ...extra]);
    return { code, output: lines.join('\n') };
  } finally {
    for (const spy of spies) spy.mockRestore();
  }
}

/**
 * Scaffold a project rooted at the current temp directory.
 *
 * @returns Workspace adapter rooted at the temp directory.
 */
async function scaffoldedProject(): Promise<NodeFsWorkspace> {
  const ws = new NodeFsWorkspace(dir);
  await scaffoldProject(ws, { manuscriptId: 'demo', protocol: PROTOCOL });
  return ws;
}

/**
 * Migrate addBlock's legacy block fixtures to the prefixed layout.
 *
 * Renames every un-prefixed `blocks/<short>.qmd` to `blocks/_<short>.qmd`
 * and rewrites the matching include lines in `article.qmd`, so the seeded
 * project follows the `blocks/_<short>.qmd` convention.
 *
 * @param ws - Workspace of the scaffolded project.
 * @returns Resolves once every block file and include line is prefixed.
 */
async function normalizeBlockFixtures(ws: NodeFsWorkspace): Promise<void> {
  const blocksDir = `${MANUSCRIPT_DIR}/blocks`;
  const articlePath = `${MANUSCRIPT_DIR}/article.qmd`;
  for (const file of await ws.listFiles(blocksDir)) {
    if (file.startsWith('_') || !file.endsWith('.qmd')) continue;
    const content = await ws.readFile(`${blocksDir}/${file}`);
    await ws.writeFile(`${blocksDir}/_${file}`, content ?? '');
    await ws.deleteFile(`${blocksDir}/${file}`);
    const short = file.replace(/\.qmd$/, '');
    const article = (await ws.readFile(articlePath)) ?? '';
    await ws.writeFile(
      articlePath,
      article.replaceAll(`blocks/${short}.qmd`, `blocks/_${short}.qmd`),
    );
  }
}

/**
 * Add a second registered manuscript whose frontmatter is invalid.
 *
 * @returns Workspace adapter rooted at the temp directory.
 */
async function twoManuscriptProject(): Promise<NodeFsWorkspace> {
  const ws = await scaffoldedProject();
  cpSync(join(dir, MANUSCRIPT_DIR), join(dir, SECOND_DIR), { recursive: true });
  const config = readFileSync(join(dir, 'opendraft.yml'), 'utf8');
  writeFileSync(join(dir, 'opendraft.yml'), `${config}  - id: other\n    path: ${SECOND_DIR}\n`);
  writeFileSync(join(dir, SECOND_DIR, '_frontmatter.yml'), 'keywords: []\n');
  return ws;
}

/**
 * Register temp-directory lifecycle hooks for a describe block.
 */
function useTempDir(): void {
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'opendraft-cli-'));
  });

  afterEach(() => {
    rmSync(dir, { recursive: true, force: true });
  });
}

describe('runCli — validate: config and metadata', () => {
  useTempDir();

  it('returns 0 for a project built with scaffoldProject plus addBlock', async () => {
    const ws = await scaffoldedProject();
    await addBlock(ws, MANUSCRIPT_DIR, 0, 'Introduction');
    await normalizeBlockFixtures(ws);

    const run = await runValidate(dir);

    expect(run.code).toBe(0);
  });

  it('returns 1 and names opendraft.yml when the config is invalid', async () => {
    await scaffoldedProject();
    writeFileSync(join(dir, 'opendraft.yml'), 'protocol:\n  name: opendraft\n');

    const run = await runValidate(dir);

    expect(run.code).toBe(1);
    expect(run.output).toContain('opendraft.yml');
    expect(run.output).toContain('OD101:');
  });

  it('returns 1 and names _frontmatter.yml when frontmatter is invalid', async () => {
    await scaffoldedProject();
    writeFileSync(join(dir, MANUSCRIPT_DIR, '_frontmatter.yml'), 'keywords: []\n');

    const run = await runValidate(dir);

    expect(run.code).toBe(1);
    expect(run.output).toContain('_frontmatter.yml');
  });
});

describe('runCli — validate: manuscript scoping', () => {
  useTempDir();

  it('reports findings for the manuscript selected with -m only', async () => {
    await twoManuscriptProject();

    const run = await runValidate(dir, ['-m', 'demo']);

    expect(run.code).toBe(0);
    expect(run.output).not.toContain(SECOND_DIR);
  });

  it('exits 2 and lists the registered ids for an unknown manuscript', async () => {
    await twoManuscriptProject();

    const run = await runValidate(dir, ['-m', 'ghost']);

    expect(run.code).toBe(2);
    expect(run.output).toContain('demo');
    expect(run.output).toContain('other');
  });

  it('omits the other manuscript from the --json report', async () => {
    await twoManuscriptProject();

    const run = await runValidate(dir, ['--json', '-m', 'demo']);
    const report = JSON.parse(run.output) as {
      errors: Array<{ location: string }>;
      warnings: Array<{ location: string }>;
    };

    const locations = [...report.errors, ...report.warnings].map((f) => f.location);
    expect(locations.some((location) => location.startsWith(SECOND_DIR))).toBe(false);
  });
});

describe('runCli — validate: assembly', () => {
  useTempDir();

  it('returns 1 when the assembly includes a missing block file', async () => {
    const ws = await scaffoldedProject();
    await addBlock(ws, MANUSCRIPT_DIR, 0, 'Introduction');
    await normalizeBlockFixtures(ws);
    const articlePath = join(dir, MANUSCRIPT_DIR, 'article.qmd');
    const article = readFileSync(articlePath, 'utf8');
    writeFileSync(
      articlePath,
      article.replace('::: {#refs}', '{{< include blocks/_ghost.qmd >}}\n::: {#refs}'),
    );
    const run = await runValidate(dir);
    expect(run.code).toBe(1);
    expect(run.output).toContain('ghost.qmd');
    expect(run.output).toContain('OD303:');
  });

  it('returns 1 and prints the duplicate anchor once when two included blocks share the same sec anchor', async () => {
    const ws = await scaffoldedProject();
    await addBlock(ws, MANUSCRIPT_DIR, 0, 'Introduction');
    await addBlock(ws, MANUSCRIPT_DIR, 1, 'Methods');
    await normalizeBlockFixtures(ws);
    writeFileSync(
      join(dir, MANUSCRIPT_DIR, 'blocks', '_methods.qmd'),
      '# Methods {#sec-introduction}\n',
    );
    const run = await runValidate(dir);
    expect(run.code).toBe(1);
    expect(run.output).toContain('sec-introduction');
    expect(run.output).toContain('OD307:');
    expect(run.output.match(/duplicate anchor/g) ?? []).toHaveLength(1);
  });

  it('reports an orphan block file as a warning and returns 0', async () => {
    const ws = await scaffoldedProject();
    await addBlock(ws, MANUSCRIPT_DIR, 0, 'Introduction');
    await normalizeBlockFixtures(ws);
    await ws.writeFile(`${MANUSCRIPT_DIR}/blocks/_scratch.qmd`, '# Scratch {#sec-scratch}\n');
    const run = await runValidate(dir);
    expect(run.code).toBe(0);
    expect(run.output.toLowerCase()).toContain('orphan');
    expect(run.output).toContain('scratch.qmd');
    expect(run.output).toContain('OD306:');
  });
});
