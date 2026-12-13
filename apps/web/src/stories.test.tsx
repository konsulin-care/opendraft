// @vitest-environment jsdom
/**
 * Portable-stories smoke test for every `*.stories.tsx` module of the web app.
 *
 * The project preview imports the Tailwind stylesheet, which does not load in
 * the jsdom suite, so it is mocked with an empty annotation set. Storybook
 * composes each CSF module and every exported story is rendered once, which
 * fails the suite when a story throws or a discovered module exports nothing.
 */

import { afterEach, describe, expect, it, vi } from 'vitest';
import type { ComponentType } from 'react';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { composeStories, setProjectAnnotations } from '@storybook/react';
import * as previewAnnotations from '../.storybook/preview';
import * as ConflictCardStories from './components/conflicts/ConflictCard.stories';
import * as MergeDialogStories from './review/MergeDialog.stories';
import * as ApproveMergeDialogStories from './review/ApproveMergeDialog.stories';
import * as ProposalListStories from './review/ProposalList.stories';
import * as RoundBarStories from './review/RoundBar.stories';
import * as ReaderHeaderStories from './reader/ReaderHeader.stories';
import * as CompareSummaryStories from './reader/CompareSummary.stories';
import * as ReaderLoadErrorStories from './reader/ReaderLoadError.stories';
import * as ReaderUpdateBannerStories from './reader/ReaderUpdateBanner.stories';
import { HEAD_MOVED_MESSAGE } from './review/MergeDialog';

vi.mock('../.storybook/preview', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../.storybook/preview')>();
  return { ...actual, default: {} };
});

vi.mock('./components/SourceEditor', () => ({
  SourceEditor: ({
    value,
    onChange,
  }: {
    value: string;
    onChange: (value: string) => void;
  }) => (
    <textarea
      aria-label="Combined text"
      value={value}
      onChange={(event) => onChange(event.target.value)}
    />
  ),
}));

/** Shape of a CSF module as returned by `import.meta.glob`. */
interface StoryModule {
  /** CSF default export describing the meta of the module. */
  default?: unknown;
  /** Story exports keyed by export name. */
  [key: string]: unknown;
}

const storyModules = import.meta.glob('./**/*.stories.tsx', {
  eager: true,
}) as Record<string, StoryModule>;

setProjectAnnotations([previewAnnotations.default]);

/**
 * Compose the stories of one CSF module, failing when it exports none.
 *
 * @param modulePath - Path of the discovered stories module, used in the error.
 * @param module - The imported CSF module.
 * @returns The composed story components keyed by export name.
 */
function composeModule(modulePath: string, module: StoryModule): Record<string, ComponentType> {
  const stories = composeStories(module as never) as Record<string, ComponentType>;
  if (Object.keys(stories).length === 0) {
    throw new Error(`Stories module ${modulePath} exports no story`);
  }
  return stories;
}

afterEach(cleanup);

describe('portable stories', () => {
  it('discovers at least one stories module', () => {
    expect(Object.keys(storyModules).length).toBeGreaterThan(0);
  });

  it('fails a module that exports no story', () => {
    expect(() => composeModule('./empty.stories.tsx', { default: { title: 'Empty' } })).toThrow(
      'exports no story',
    );
  });

  for (const [modulePath, module] of Object.entries(storyModules)) {
    describe(modulePath, () => {
      const stories = composeModule(modulePath, module);

      for (const [storyName, Story] of Object.entries(stories)) {
        it(`renders ${storyName}`, () => {
          render(<Story />);
        });
      }
    });
  }
});

const LOCAL_TEXT = 'OpenDraft keeps your manuscript in a Git repository you own.';
const REMOTE_TEXT = 'OpenDraft stores your manuscript in a repository you control.';

describe('ConflictCard stories', () => {
  const { Unresolved, ResolvedLocal, ResolvedRemote } = composeStories(ConflictCardStories);

  it('renders both sides of an unresolved hunk', () => {
    render(<Unresolved />);
    expect(screen.getByText(LOCAL_TEXT)).toBeInTheDocument();
    expect(screen.getByText(REMOTE_TEXT)).toBeInTheDocument();
  });

  it('renders the chosen local side of a resolved hunk', () => {
    render(<ResolvedLocal />);
    expect(screen.getByText(LOCAL_TEXT)).toBeInTheDocument();
    expect(screen.queryByText(REMOTE_TEXT)).not.toBeInTheDocument();
  });

  it('renders the chosen remote side of a resolved hunk', () => {
    render(<ResolvedRemote />);
    expect(screen.getByText(REMOTE_TEXT)).toBeInTheDocument();
    expect(screen.queryByText(LOCAL_TEXT)).not.toBeInTheDocument();
  });
});

describe('MergeDialog stories', () => {
  const { Merged, NotMergeable, HeadMoved } = composeStories(MergeDialogStories);

  it('renders the merged outcome and closes with the merge commit', async () => {
    const onMerged = vi.fn();
    const onClose = vi.fn();
    render(<Merged onMerged={onMerged} onClose={onClose} />);
    expect(screen.getByTestId('merge-dialog-title')).toHaveTextContent('Review session for intro');
    fireEvent.click(screen.getByTestId('merge-dialog-merge'));

    await waitFor(() => expect(onMerged).toHaveBeenCalledWith('b'.repeat(40)));
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(screen.queryByTestId('merge-dialog-error')).not.toBeInTheDocument();
  });

  it('renders the not-mergeable outcome message', async () => {
    render(<NotMergeable />);
    fireEvent.click(screen.getByTestId('merge-dialog-merge'));
    expect(await screen.findByTestId('merge-dialog-error')).toHaveTextContent(
      "This project's settings block merging. Ask the owner to allow merge commits.",
    );
  });

  it('renders the head-moved outcome message', async () => {
    render(<HeadMoved />);
    fireEvent.click(screen.getByTestId('merge-dialog-merge'));
    expect(await screen.findByTestId('merge-dialog-error')).toHaveTextContent(HEAD_MOVED_MESSAGE);
  });
});

describe('ProposalList stories', () => {
  const { Open, RevisionNeeded, Merged, Closed } = composeStories(ProposalListStories);

  it('renders the open proposals', () => {
    render(<Open />);
    expect(screen.getByText('Review session for chapter two')).toBeInTheDocument();
    expect(screen.getByText('Review session for the methods section')).toBeInTheDocument();
  });

  it('renders a proposal in the revision-needed state', () => {
    render(<RevisionNeeded />);
    expect(
      screen.getByText('Revision needed: review session for the introduction'),
    ).toBeInTheDocument();
  });

  it('renders a proposal in the merged state', () => {
    render(<Merged />);
    expect(screen.getByText('Merged: round 2 review session')).toBeInTheDocument();
  });

  it('renders a proposal in the closed state', () => {
    render(<Closed />);
    expect(screen.getByText('Closed: superseded review session')).toBeInTheDocument();
  });
});

describe('ApproveMergeDialog stories', () => {
  const { Default, Untagged, ReviewerNotes } = composeStories(ApproveMergeDialogStories);

  it('renders the dialog of a tagged project', () => {
    render(<Default />);
    expect(screen.getByTestId('approve-merge-title')).toHaveTextContent(
      'Round 2 approved via PR #12',
    );
  });

  it('renders the dialog before the project has a version tag', () => {
    render(<Untagged />);
    expect(screen.getByTestId('approve-merge-title')).toHaveTextContent(
      'Round 1 approved via PR #1',
    );
  });

  it('renders the dialog with reviewer verdicts', () => {
    render(<ReviewerNotes />);
    expect(screen.getByTestId('approve-merge-submit')).toBeInTheDocument();
  });
});

describe('RoundBar stories', () => {
  const { Idle, Transcribing } = composeStories(RoundBarStories);

  it('renders no bar while no transcription source is staged', () => {
    render(<Idle />);
    expect(screen.queryByTestId('round-bar')).not.toBeInTheDocument();
  });

  it('renders the transcribing attribution strip', async () => {
    render(<Transcribing />);
    expect(await screen.findByTestId('transcribe-strip')).toHaveTextContent(
      'Transcribing feedback from Abua',
    );
  });
});

describe('CompareSummary stories', () => {
  const { Ahead, Behind, Identical } = composeStories(CompareSummaryStories);

  it('renders a head that is ahead of its base', async () => {
    render(<Ahead />);
    expect(await screen.findByText('3 commits, 2 manuscript files changed')).toBeInTheDocument();
  });

  it('renders a base that is ahead of the compared head', async () => {
    render(<Behind />);
    expect(await screen.findByText('1 commit, 1 manuscript file changed')).toBeInTheDocument();
  });

  it('renders two identical refs', async () => {
    render(<Identical />);
    expect(await screen.findByText('0 commits, 0 manuscript files changed')).toBeInTheDocument();
  });
});

describe('ReaderLoadError stories', () => {
  const { RateLimited, RateLimitedWithoutReset, NotFound, Generic } =
    composeStories(ReaderLoadErrorStories);

  it('renders the rate-limit error with a reset time', () => {
    render(<RateLimited />);
    expect(screen.getByText(/GitHub rate limit reached/)).toHaveTextContent(
      /try again after \d\d:\d\d\./,
    );
  });

  it('renders the rate-limit error without a reset time', () => {
    render(<RateLimitedWithoutReset />);
    expect(
      screen.getByText('GitHub rate limit reached. Sign in for higher limits.'),
    ).toBeInTheDocument();
  });

  it('renders the not-found error', () => {
    render(<NotFound />);
    expect(screen.getByText('Repository not found or private.')).toBeInTheDocument();
  });

  it('renders the generic error message', () => {
    render(<Generic />);
    expect(screen.getByRole('alert')).toHaveTextContent('The repository could not be read.');
  });
});

describe('ReaderHeader stories', () => {
  const { SignedIn, Anonymous } = composeStories(ReaderHeaderStories);

  it('renders the signed-in header with the published repository', () => {
    render(<SignedIn />);
    expect(screen.getByTestId('reader-header')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /demo-lab\/citizen-science/ })).toHaveAttribute(
      'href',
      'https://github.com/demo-lab/citizen-science',
    );
  });

  it('renders the anonymous header without a manuscript selection', () => {
    render(<Anonymous />);
    expect(screen.getByTestId('reader-header')).toBeInTheDocument();
    expect(screen.queryByTestId('manuscript-switcher')).not.toBeInTheDocument();
  });
});

describe('ReaderUpdateBanner stories', () => {
  const { NewerVersionAvailable } = composeStories(ReaderUpdateBannerStories);

  it('renders the newer-version message and refresh action', () => {
    render(<NewerVersionAvailable />);
    expect(screen.getByText('A newer version is available.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Refresh' })).toBeInTheDocument();
  });
});
