// @vitest-environment jsdom
/**
 * ManuscriptView review integration: threads loaded from the manuscript's
 * `_review` session files render in the review panel, and an anonymous reader
 * gets the thread list without decision or save controls.
 */
import { describe, expect, it } from 'vitest';
import { fireEvent, render, screen, within } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { MemoryWorkspace } from '@opendraft/workspace';
import { serializeSession } from '@opendraft/review';
import { ManuscriptView } from './ManuscriptView';

/** Manuscript directory used by every fixture. */
const DIR = 'manuscripts/reviewed';

/** Project key scoping the persisted block-editor state. */
const PROJECT = 'project-review';

/** Base commit SHA shared by fixtures. */
const BASE = 'a'.repeat(40);

/** Assembly including the block the thread anchors to. */
const ARTICLE = [
  '---',
  'metadata-files:',
  '- _author.yml',
  '---',
  '',
  '{{< include blocks/_intro.qmd >}}',
  '',
  '::: {#refs}',
  ':::',
  '',
].join('\n');

/** Block text anchoring the comment fixture. */
const INTRO = '# Introduction {#sec-intro .deo-section}\n\nHello world.\n';

/** Session file holding one open comment thread by `sari`. */
const SESSION = serializeSession({
  schema: 'opendraft/review@1',
  base: BASE,
  items: [
    {
      id: 'sari-7k2f',
      file: 'blocks/_intro.qmd',
      start: 41,
      end: 46,
      exact: 'Hello',
      comment: 'Consider tightening this sentence.',
      at: '2026-11-27T10:00:00Z',
    },
  ],
});

/**
 * Render the manuscript view over a workspace with one review session.
 *
 * @param reviewLogin - Login passed to the view; empty for anonymous readers.
 * @returns The rendered view.
 */
async function renderReviewed(reviewLogin = 'budi') {
  const workspace = new MemoryWorkspace();
  await workspace.writeFile(`${DIR}/article.qmd`, ARTICLE);
  await workspace.writeFile(`${DIR}/blocks/_intro.qmd`, INTRO);
  await workspace.writeFile(`${DIR}/_review/20261127-100000-sari.yml`, SESSION);
  return render(
    <ManuscriptView
      workspace={workspace}
      dir={DIR}
      projectKey={PROJECT}
      readOnly
      reviewLogin={reviewLogin}
      reviewCanPush={reviewLogin !== ''}
    />,
  );
}

describe('ManuscriptView review threads', () => {
  it('lists threads from the manuscript _review session files', async () => {
    await renderReviewed();

    const row = await screen.findByTestId('thread-row');
    expect(row).toHaveAttribute('data-thread-id', 'sari-7k2f');
    expect(row).toHaveTextContent('Consider tightening this sentence.');
  });

  it('renders an anonymous reader threads without Accept, Reply or Save controls', async () => {
    await renderReviewed('');

    const row = await screen.findByTestId('thread-row');
    fireEvent.click(within(row).getByTestId('thread-compact'));

    expect(await screen.findByTestId('thread-card')).toHaveTextContent(
      'Consider tightening this sentence.',
    );
    expect(screen.queryByRole('button', { name: 'Accept' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Reply' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Save' })).toBeNull();
  });
});
