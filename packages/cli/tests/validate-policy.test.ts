import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { scaffoldProject } from '@opendraft/manuscript';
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

/** Configuration that fails schema validation with code OD101. */
const INVALID_CONFIG = 'protocol:\n  name: opendraft\n';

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
 * Append YAML lines to the project configuration.
 *
 * @param lines - YAML fragment appended after the scaffolded config.
 */
function appendConfig(lines: string): void {
  const config = readFileSync(join(dir, 'opendraft.yml'), 'utf8');
  writeFileSync(join(dir, 'opendraft.yml'), `${config.trimEnd()}\n${lines}`);
}

/**
 * Register temp-directory lifecycle hooks for a describe block.
 */
function useTempDir(): void {
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'opendraft-cli-policy-'));
  });

  afterEach(() => {
    rmSync(dir, { recursive: true, force: true });
  });
}

describe('runCli — validate: ignore policy', () => {
  useTempDir();

  it('exits 0 when --ignore names every remaining error code', async () => {
    await scaffoldedProject();
    writeFileSync(join(dir, 'opendraft.yml'), INVALID_CONFIG);

    const run = await runValidate(dir, ['--ignore', 'OD101']);

    expect(run.code).toBe(0);
  });

  it('suppresses policy.ignore codes from opendraft.yml without a flag', async () => {
    await scaffoldedProject();
    writeFileSync(join(dir, 'opendraft.yml'), `${INVALID_CONFIG}policy:\n  ignore:\n    - OD101\n`);

    const run = await runValidate(dir);

    expect(run.code).toBe(0);
  });

  it('exits 2 when --ignore names an undeclared code', async () => {
    await scaffoldedProject();

    const run = await runValidate(dir, ['--ignore', 'OD999']);

    expect(run.code).toBe(2);
    expect(run.output).toContain('OD999');
  });
});

describe('runCli — validate: maxWarnings policy', () => {
  useTempDir();

  it('exits 1 with one policy error when the warning count exceeds the budget', async () => {
    const ws = await scaffoldedProject();
    await ws.writeFile(`${MANUSCRIPT_DIR}/blocks/_scratch.qmd`, '# Scratch {#sec-scratch}\n');
    appendConfig('policy:\n  maxWarnings: 0\n');

    const run = await runValidate(dir);

    expect(run.code).toBe(1);
    expect(run.output).toContain('policy');
    expect(run.output).toContain('maxWarnings');
    expect(run.output.match(/exceeds policy\.maxWarnings/g) ?? []).toHaveLength(1);
  });
});
