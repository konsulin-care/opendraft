// @vitest-environment jsdom
/**
 * Seeded demo manuscript tests.
 *
 * Each scenario seeds gitstub repositories. These tests read the seeded files
 * through the gitstub routes, write them into a memory workspace and render the
 * real read-only manuscript view, proving the scenario's landing page carries
 * seeded content and assembled sections instead of an empty local project.
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { MemoryFS } from '@opendraft/git';
import { MemoryWorkspace } from '@opendraft/workspace';
import { createGitstub } from '../../gitstub';
import type { Gitstub } from '../../gitstub';
import { installBlockBodyHarness, uninstallBlockBodyHarness } from '../../block-editor/block-body-harness';
import { ManuscriptView } from '../../components/ManuscriptView';
import { getScenario } from './index';
import { MAINTAINER_REVIEW_COMMENT } from './review-session';
import { seedScenario } from './seed-scenario';

/** Owner of the seeded scenario repositories. */
const OWNER = 'demo-lab';

/** Repository name of the seeded scenario repositories. */
const REPO = 'paper';

/** Manuscript directory inside the seeded repositories. */
const DIR = 'manuscripts/paper';

/** Title of the seeded demo manuscript. */
const TITLE = 'Coastal Resilience Under Rising Seas';

/** Author of the seeded demo manuscript. */
const AUTHOR = 'Ada Lovelace';

/** Opening sentence of the seeded base introduction block. */
const BASE_INTRO = 'Coastal communities face rising seas and need evidence-based adaptation.';

/** One entry of a gitstub tree reply. */
interface TreeEntry {
  /** Repository-relative path of the entry. */
  path: string;
  /** Git object type: `blob` or `tree`. */
  type: string;
  /** Object sha of the entry. */
  sha: string;
}

/** Answer one request through the gitstub route table. */
async function gitstubJson<T>(gitstub: Gitstub, url: string): Promise<T> {
  const response = await gitstub.handle(new Request(url));
  if (!response || !response.ok) throw new Error(`gitstub did not serve ${url}`);
  return (await response.json()) as T;
}

/**
 * Read every file of a scenario ref into a memory workspace.
 * @param scenarioId - Scenario to seed into the gitstub.
 * @param ref - Branch or tag to read the files from.
 * @returns Workspace holding the seeded files of that ref.
 */
async function seededWorkspace(
  scenarioId: string,
  ref = 'main',
): Promise<MemoryWorkspace> {
  const gitstub = createGitstub({ fs: new MemoryFS() });
  const scenario = getScenario(scenarioId);
  if (!scenario) throw new Error(`missing ${scenarioId} scenario`);
  await seedScenario(gitstub, scenario);

  const commit = await gitstubJson<{ commit: { tree: { sha: string } } }>(
    gitstub,
    `https://api.github.com/repos/${OWNER}/${REPO}/commits/${ref}`,
  );
  const tree = await gitstubJson<{ tree: TreeEntry[] }>(
    gitstub,
    `https://api.github.com/repos/${OWNER}/${REPO}/git/trees/${commit.commit.tree.sha}`,
  );

  const workspace = new MemoryWorkspace();
  for (const entry of tree.tree) {
    if (entry.type !== 'blob') continue;
    const response = await gitstub.handle(
      new Request(`https://raw.githubusercontent.com/${OWNER}/${REPO}/${ref}/${entry.path}`),
    );
    if (!response || !response.ok) throw new Error(`missing seeded file ${entry.path}`);
    await workspace.writeFile(entry.path, await response.text());
  }
  return workspace;
}

/** Render the read-only manuscript view over a seeded scenario ref. */
async function renderSeeded(scenarioId: string, ref = 'main'): Promise<HTMLElement> {
  const workspace = await seededWorkspace(scenarioId, ref);
  const { container } = render(
    <ManuscriptView
      workspace={workspace}
      dir={DIR}
      projectKey={`demo:${scenarioId}`}
      readOnly
    />,
  );
  return container;
}

beforeEach(installBlockBodyHarness);
afterEach(uninstallBlockBodyHarness);

describe('seeded suggest and review manuscripts', () => {
  it('renders the seeded contributor-submit manuscript read-only', async () => {
    const container = await renderSeeded('contributor-submit');

    expect(await screen.findByRole('heading', { name: TITLE })).toBeInTheDocument();
    expect(await screen.findByText(AUTHOR)).toBeInTheDocument();
    await waitFor(
      () => {
        expect(container.textContent).toContain(BASE_INTRO);
      },
      { timeout: 10000 },
    );
  }, 30000);

  it('renders the revision-needed maintainer review thread and count of one', async () => {
    await renderSeeded('revision-needed');

    expect(await screen.findByTestId('comments-chip')).toHaveTextContent('Comments (1)');
    expect(await screen.findByTestId('review-sidebar')).toBeInTheDocument();
    expect(await screen.findByTestId('review-open-count')).toHaveTextContent('1 open');
    const row = await screen.findByTestId('thread-row');
    expect(row).toHaveTextContent('demo-maintainer');
    expect(row).toHaveTextContent(MAINTAINER_REVIEW_COMMENT);
  }, 30000);

  it('renders the seeded approve-merge review manuscript read-only', async () => {
    const container = await renderSeeded('approve-merge');

    expect(await screen.findByRole('heading', { name: 'Introduction' })).toBeInTheDocument();
    await waitFor(
      () => {
        expect(container.textContent).toContain(BASE_INTRO);
      },
      { timeout: 10000 },
    );
  }, 30000);
});

describe('seeded reader manuscripts', () => {
  it('renders the reader-public main manuscript with the expanded introduction', async () => {
    const container = await renderSeeded('reader-public');

    expect(await screen.findByRole('heading', { name: 'Introduction' })).toBeInTheDocument();
    await waitFor(
      () => {
        expect(container.textContent).toContain(BASE_INTRO);
      },
      { timeout: 10000 },
    );
  }, 30000);

  it('renders the reader-tag v1.0 manuscript with the base introduction', async () => {
    const container = await renderSeeded('reader-tag', 'v1.0');

    expect(await screen.findByRole('heading', { name: 'Introduction' })).toBeInTheDocument();
    await waitFor(
      () => {
        expect(container.textContent).toContain('Coastal communities face rising seas.');
      },
      { timeout: 10000 },
    );
  }, 30000);

  it('renders the reader-compare feature manuscript with introduction and discussion', async () => {
    const container = await renderSeeded('reader-compare', 'feature');

    expect(await screen.findByRole('heading', { name: 'Introduction' })).toBeInTheDocument();
    expect(await screen.findByRole('heading', { name: 'Discussion' })).toBeInTheDocument();
    await waitFor(
      () => {
        expect(container.textContent).toContain('Adaptation measures buy time.');
      },
      { timeout: 10000 },
    );
  }, 30000);
});
