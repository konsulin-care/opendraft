// @vitest-environment jsdom
/** Portable-stories smoke test for every `*.stories.tsx` module of the web app. */
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { ComponentType } from 'react';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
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
import * as DraftStateChipStories from './components/header/DraftStateChip.stories';
import * as DetailsPanelStories from './components/header/DetailsPanel.stories';
import * as UserMenuStories from './components/header/UserMenu.stories';
import * as ManuscriptPickerStories from './components/header/ManuscriptPicker.stories';
import * as ReaderLoadErrorStories from './reader/ReaderLoadError.stories';
import * as ReaderUpdateBannerStories from './reader/ReaderUpdateBanner.stories';
import { HEAD_MOVED_MESSAGE } from './review/MergeDialog';
vi.mock('../.storybook/preview', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../.storybook/preview')>();
  return { ...actual, default: {} };
});
vi.mock('./components/SourceEditor', () => ({
  SourceEditor: ({ value, onChange }: { value: string; onChange: (value: string) => void }) => (
    <textarea
      aria-label="Combined text"
      value={value}
      onChange={(event) => onChange(event.target.value)}
    />
  ),
}));
/** Shape of a CSF module as returned by `import.meta.glob`. */
interface StoryModule {
  default?: unknown;
  [key: string]: unknown;
}
const storyModules = import.meta.glob('./**/*.stories.tsx', {
  eager: true,
}) as Record<string, StoryModule>;
setProjectAnnotations([previewAnnotations.default]);

function composeModule(modulePath: string, module: StoryModule): Record<string, ComponentType> {
  const stories = composeStories(module as never) as Record<string, ComponentType>;
  if (Object.keys(stories).length === 0) {
    throw new Error(`Stories module ${modulePath} exports no story`);
  }
  return stories;
}

function check(Story: ComponentType, assert: () => void): void {
  render(<Story />);
  assert();
  cleanup();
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
describe('conflict card stories', () => {
  it('renders both sides and each chosen side of a conflict hunk', () => {
    const { Unresolved, ResolvedLocal, ResolvedRemote } = composeStories(ConflictCardStories);
    const local = 'OpenDraft keeps your manuscript in a Git repository you own.';
    const remote = 'OpenDraft stores your manuscript in a repository you control.';
    check(Unresolved, () => {
      expect(screen.getByText(local)).toBeInTheDocument();
      expect(screen.getByText(remote)).toBeInTheDocument();
    });
    check(ResolvedLocal, () => {
      expect(screen.getByText(local)).toBeInTheDocument();
      expect(screen.queryByText(remote)).not.toBeInTheDocument();
    });
    check(ResolvedRemote, () => {
      expect(screen.getByText(remote)).toBeInTheDocument();
      expect(screen.queryByText(local)).not.toBeInTheDocument();
    });
  });
});
describe('merge and approve stories', () => {
  it('renders the merged, not-mergeable and head-moved outcomes', async () => {
    const { Merged, NotMergeable, HeadMoved } = composeStories(MergeDialogStories);
    const onMerged = vi.fn();
    const onClose = vi.fn();
    render(<Merged onMerged={onMerged} onClose={onClose} />);
    expect(screen.getByTestId('merge-dialog-title')).toHaveTextContent('Review session for intro');
    fireEvent.click(screen.getByTestId('merge-dialog-merge'));
    await waitFor(() => expect(onMerged).toHaveBeenCalledWith('b'.repeat(40)));
    expect(onClose).toHaveBeenCalledTimes(1);
    cleanup();
    render(<NotMergeable />);
    fireEvent.click(screen.getByTestId('merge-dialog-merge'));
    expect(await screen.findByTestId('merge-dialog-error')).toHaveTextContent(
      "This project's settings block merging. Ask the owner to allow merge commits.",
    );
    cleanup();
    render(<HeadMoved />);
    fireEvent.click(screen.getByTestId('merge-dialog-merge'));
    expect(await screen.findByTestId('merge-dialog-error')).toHaveTextContent(HEAD_MOVED_MESSAGE);
  });
  it('renders every proposal state', () => {
    const { Open, RevisionNeeded, Merged, Closed } = composeStories(ProposalListStories);
    const cases: Array<[ComponentType, string]> = [
      [Open, 'Review session for chapter two'],
      [Open, 'Review session for the methods section'],
      [RevisionNeeded, 'Revision needed: review session for the introduction'],
      [Merged, 'Merged: round 2 review session'],
      [Closed, 'Closed: superseded review session'],
    ];
    for (const [Story, text] of cases) {
      check(Story, () => expect(screen.getByText(text)).toBeInTheDocument());
    }
  });
  it('renders tagged, untagged and reviewed approve dialogs', () => {
    const { Default, Untagged, ReviewerNotes } = composeStories(ApproveMergeDialogStories);
    check(Default, () =>
      expect(screen.getByTestId('approve-merge-title')).toHaveTextContent(
        'Round 2 approved via PR #12',
      ),
    );
    check(Untagged, () =>
      expect(screen.getByTestId('approve-merge-title')).toHaveTextContent('Round 1 approved via PR #1'),
    );
    check(ReviewerNotes, () =>
      expect(screen.getByTestId('approve-merge-submit')).toBeInTheDocument(),
    );
  });
});
describe('round bar and compare stories', () => {
  it('renders no round bar while idle', () => {
    const { Idle } = composeStories(RoundBarStories);
    check(Idle, () => expect(screen.queryByTestId('round-bar')).not.toBeInTheDocument());
  });
  it('renders the transcribing attribution strip', async () => {
    const { Transcribing } = composeStories(RoundBarStories);
    render(<Transcribing />);
    expect(await screen.findByTestId('transcribe-strip')).toHaveTextContent(
      'Transcribing feedback from Abua',
    );
  });
  it('renders ahead, behind and identical compare summaries', async () => {
    const { Ahead, Behind, Identical } = composeStories(CompareSummaryStories);
    const cases: Array<[ComponentType, string]> = [
      [Ahead, '3 commits, 2 manuscript files changed'],
      [Behind, '1 commit, 1 manuscript file changed'],
      [Identical, '0 commits, 0 manuscript files changed'],
    ];
    for (const [Story, text] of cases) {
      render(<Story />);
      expect(await screen.findByText(text)).toBeInTheDocument();
      cleanup();
    }
  });
});
describe('draft state chip stories', () => {
  it('renders one chip per write mode with its label', () => {
    const { Editing, Suggesting, Transcribing } = composeStories(DraftStateChipStories);
    const cases: Array<[ComponentType, string]> = [
      [Editing, 'Editing'],
      [Suggesting, 'Suggesting'],
      [Transcribing, 'Transcribing'],
    ];
    for (const [Story, label] of cases) {
      check(Story, () => expect(screen.getByTestId('draft-state')).toHaveTextContent(label));
    }
  });
  it('renders the saved and saving chip without an attention dot', () => {
    const { Saved, Saving } = composeStories(DraftStateChipStories);
    for (const Story of [Saved, Saving]) {
      check(Story, () => {
        expect(screen.getByTestId('draft-state')).toBeInTheDocument();
        expect(screen.queryByTestId('draft-state-dot')).not.toBeInTheDocument();
      });
    }
  });
  it('renders red and amber attention dots', () => {
    const { SaveFailed, NeedsAttention } = composeStories(DraftStateChipStories);
    check(SaveFailed, () =>
      expect(screen.getByTestId('draft-state-dot').className).toContain('red'),
    );
    check(NeedsAttention, () =>
      expect(screen.getByTestId('draft-state-dot').className).toContain('amber'),
    );
  });
});
describe('details panel stories', () => {
  it('renders GitHub, device-only and unnamed details panels', () => {
    const { GithubDraft, LocalProject, UnnamedManuscript } = composeStories(DetailsPanelStories);
    render(<GithubDraft />);
    expect(screen.getByRole('region', { name: 'Manuscript details' })).toHaveTextContent(
      'draft/alpha',
    );
    expect(screen.getByRole('link', { name: 'View suggestion' })).toHaveAttribute(
      'href',
      'https://github.com/demo-lab/citizen-science/pull/12',
    );
    cleanup();
    render(<LocalProject />);
    expect(screen.getByRole('region', { name: 'Manuscript details' })).toHaveTextContent(
      'Only on this device',
    );
    expect(screen.queryByText('Local branch')).not.toBeInTheDocument();
    cleanup();
    render(<UnnamedManuscript />);
    expect(screen.queryByLabelText('Manuscript name')).not.toBeInTheDocument();
  });
});
describe('header menu stories', () => {
  it('renders the signed-out and signed-in user menus', () => {
    const { SignedOut, SignedIn } = composeStories(UserMenuStories);
    render(<SignedOut />);
    fireEvent.click(screen.getByRole('button', { name: 'Account' }));
    expect(screen.getByRole('menuitem', { name: 'Sign in with GitHub' })).toBeInTheDocument();
    cleanup();
    render(<SignedIn />);
    fireEvent.click(screen.getByRole('button', { name: 'Account' }));
    expect(screen.getByText('Signed in as @demo-maintainer')).toBeInTheDocument();
    expect(screen.getByRole('menuitem', { name: 'Sign out' })).toBeInTheDocument();
  });
  it('renders the current manuscript and all-manuscripts row', () => {
    const { Default, WithAllManuscripts } = composeStories(ManuscriptPickerStories);
    render(<Default />);
    const dialog = screen.getByRole('dialog', { name: 'Select manuscript' });
    expect(within(dialog).getByRole('button', { name: /Introduction/ })).toHaveAttribute(
      'aria-current',
      'true',
    );
    cleanup();
    render(<WithAllManuscripts />);
    expect(screen.getByRole('button', { name: 'All manuscripts' })).toBeInTheDocument();
  });
});
describe('reader stories', () => {
  it('renders rate-limit errors with and without a reset time', () => {
    const { RateLimited, RateLimitedWithoutReset } = composeStories(ReaderLoadErrorStories);
    check(RateLimited, () =>
      expect(screen.getByText(/GitHub rate limit reached/)).toHaveTextContent(
        /try again after \d\d:\d\d\./,
      ),
    );
    check(RateLimitedWithoutReset, () =>
      expect(
        screen.getByText('GitHub rate limit reached. Sign in for higher limits.'),
      ).toBeInTheDocument(),
    );
  });
  it('renders the reader load errors', () => {
    const { NotFound, Generic } = composeStories(ReaderLoadErrorStories);
    check(NotFound, () =>
      expect(screen.getByText('Repository not found or private.')).toBeInTheDocument(),
    );
    check(Generic, () =>
      expect(screen.getByRole('alert')).toHaveTextContent('The repository could not be read.'),
    );
  });
  it('renders the signed-in and anonymous reader headers', () => {
    const { SignedIn, Anonymous } = composeStories(ReaderHeaderStories);
    check(SignedIn, () => {
      expect(screen.getByTestId('reader-header')).toBeInTheDocument();
      expect(screen.getByRole('link', { name: /demo-lab\/citizen-science/ })).toHaveAttribute(
        'href',
        'https://github.com/demo-lab/citizen-science',
      );
    });
    check(Anonymous, () => {
      expect(screen.getByTestId('reader-header')).toBeInTheDocument();
      expect(screen.queryByTestId('manuscript-switcher')).not.toBeInTheDocument();
    });
  });
  it('renders the newer-version banner message and refresh action', () => {
    const { NewerVersionAvailable } = composeStories(ReaderUpdateBannerStories);
    check(NewerVersionAvailable, () => {
      expect(screen.getByText('A newer version is available.')).toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'Refresh' })).toBeInTheDocument();
    });
  });
});
