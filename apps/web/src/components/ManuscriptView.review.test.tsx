// @vitest-environment jsdom
/**
 * ManuscriptView review integration: threads loaded from the manuscript's
 * `_review` session files render in the review panel, and an anonymous reader
 * gets the thread list without decision or save controls.
 */
import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { MemoryWorkspace } from '@opendraft/workspace';
import { serializeSession } from '@opendraft/review';
import type { DraftStorage } from '../review/draft-store';
import type { ReviewSaveDeps } from '../review/save-review';
import { loginUrl } from '../github/bff-client';
import { ManuscriptView } from './ManuscriptView';
import type { ManuscriptViewProps } from './ManuscriptView';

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

/** Draft storage key scoped to the fixture project and manuscript. */
const DRAFT_KEY = `review-draft:${PROJECT}:${DIR}`;

/** One unsaved draft comment by the signed-in reviewer. */
const DRAFT = JSON.stringify({
  version: 1,
  items: [
    {
      id: 'budi-3x9a',
      file: 'blocks/_intro.qmd',
      start: 41,
      end: 46,
      exact: 'Hello',
      comment: 'Draft note.',
      at: '2026-11-27T11:00:00Z',
    },
  ],
  replies: [],
  decisions: [],
});

/** In-memory draft storage preloaded with one unsaved draft item. */
const DRAFT_STORAGE: DraftStorage = {
  async get(key) {
    return key === DRAFT_KEY ? DRAFT : null;
  },
  async set() {
    // The fixture never persists new draft work.
  },
  async delete() {
    // The fixture never deletes draft work.
  },
};

/**
 * Render the manuscript view over a workspace with one review session.
 *
 * @param reviewLogin - Login passed to the view; empty for anonymous readers.
 * @param overrides - Props to replace on the fixture defaults.
 * @returns The rendered view.
 */
async function renderReviewed(
  reviewLogin = 'budi',
  overrides: Partial<ManuscriptViewProps> = {},
) {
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
      {...overrides}
    />,
  );
}

/** Recording save dependencies backed by an in-memory file map. */
function makeSaveDeps(): {
  deps: ReviewSaveDeps;
  written: Map<string, string>;
  commit: ReturnType<typeof vi.fn>;
  push: ReturnType<typeof vi.fn>;
} {
  const written = new Map<string, string>();
  const commit = vi.fn(async () => 'b'.repeat(40));
  const push = vi.fn(async () => 'ok' as const);
  return {
    written,
    commit,
    push,
    deps: {
      readPrevious: async (path) => written.get(path) ?? null,
      writeFiles: async (files) => {
        for (const [path, content] of files) written.set(path, content);
      },
      commit,
      push,
      createReviewBranch: async () => undefined,
      openPullRequest: async () => undefined,
      clearDraft: async () => undefined,
    },
  };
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

  it('renders no save bar for a signed-in editor when reviewSaveBar is false', async () => {
    await renderReviewed('budi', { reviewSaveBar: false });

    expect(await screen.findByTestId('thread-row')).toBeInTheDocument();
    expect(screen.queryByTestId('review-save-bar')).toBeNull();
  });

  it('reports the unsaved review count through onReviewUnsavedChange', async () => {
    const onReviewUnsavedChange = vi.fn();
    await renderReviewed('budi', {
      reviewSaveBar: false,
      reviewStorage: DRAFT_STORAGE,
      onReviewUnsavedChange,
    });

    await waitFor(() => expect(onReviewUnsavedChange).toHaveBeenCalledWith(1));
  });
});

describe('ManuscriptView review saving', () => {
  it('delivers a signed-in reader save through the provided save dependencies', async () => {
    const { deps, written, commit, push } = makeSaveDeps();
    await renderReviewed('budi', {
      reviewStorage: DRAFT_STORAGE,
      reviewSaveDeps: deps,
      reviewBase: BASE,
    });

    fireEvent.click(await screen.findByTestId('save-bar-save'));

    await waitFor(() => expect(commit).toHaveBeenCalled());
    expect(push).toHaveBeenCalled();
    const sessionPath = [...written.keys()].find((path) => path.includes('/_review/'));
    expect(sessionPath).toMatch(/^manuscripts\/reviewed\/_review\/.*-budi\.yml$/);
  });

  it('offers an anonymous reader a Sign in to save link while work is unsaved', async () => {
    window.history.replaceState({}, '', '/konsulin-care/citizen-science?manuscript=intro');
    await renderReviewed('', { reviewStorage: DRAFT_STORAGE });

    const link = await screen.findByTestId('save-bar-sign-in');
    expect(link).toHaveTextContent('Sign in to save');
    expect(link).toHaveAttribute(
      'href',
      loginUrl('/konsulin-care/citizen-science?manuscript=intro'),
    );
    window.history.replaceState({}, '', '/');
  });

  it('shows no save controls to an anonymous reader without unsaved work', async () => {
    await renderReviewed('');

    expect(await screen.findByTestId('thread-row')).toBeInTheDocument();
    expect(screen.queryByTestId('review-save-bar')).toBeNull();
    expect(screen.queryByTestId('save-bar-sign-in')).toBeNull();
  });
});
