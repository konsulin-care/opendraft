// @vitest-environment jsdom
/**
 * Submit preview tests: the bar label, Confirm/Back, and the preview step that
 * Submit and Send update go through before running their original action.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, renderHook, screen, waitFor, within } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import type { ProjectRecord } from '@opendraft/workspace';
import { clearDiffBase, useEditorMode } from '../../review/editor-mode';
import type { BffSession, Owner } from '../../github/bff-client';
import type { SaveGitHubResult } from '../../suggest/save';
import type { SendSuggestionResult } from '../../suggest/submit';
import type { DraftSectionDeps, UseDraftSectionInput } from '../../hooks/use-draft-section';
import { useDraftSection } from '../../hooks/use-draft-section';
import { SubmitPreviewBar } from './SubmitPreviewBar';

beforeEach(() => {
  clearDiffBase();
});

const SESSION: BffSession = { login: 'octocat', id: 42, name: 'Octo Cat', expiresAt: '2030-01-01T00:00:00Z' };
const OWNERS: Owner[] = [
  { login: 'octocat', type: 'User', avatarUrl: 'https://example.test/a.png', allRepos: true },
];
const DRAFT: ProjectRecord = {
  id: 'project-1',
  name: 'Draft',
  source: {
    kind: 'github',
    owner: 'octocat',
    repo: 'draft',
    branch: 'od-octocat/untitled-draft',
    upstream: { owner: 'konsulin-care', repo: 'draft', defaultBranch: 'main' },
    private: false,
    pushed: false,
    syncedSha: 'sync-sha',
    digest: {},
    pullNumber: null,
  },
  createdAt: 1,
  lastOpenedAt: 1,
};

/**
 * Build a copy of the GitHub draft that recorded a fork base when it started.
 *
 * @returns The draft project with a `forkBase` sha.
 */
function forkDraft(): ProjectRecord {
  const source = DRAFT.source;
  if (source.kind !== 'github') throw new Error('expected a GitHub source');
  return { ...DRAFT, source: { ...source, forkBase: 'fork-sha' } };
}

/** Build draft dependencies with inert defaults and spy hooks. */
function makeDeps(overrides: Partial<DraftSectionDeps> = {}): DraftSectionDeps {
  return {
    load: vi.fn(async () => ({ status: { state: 'draft' as const }, pendingSaves: 0 })),
    save: vi.fn(async (): Promise<SaveGitHubResult> => ({ kind: 'unchanged' })),
    send: vi.fn(async (): Promise<SendSuggestionResult> => ({ kind: 'closed', state: 'closed' })),
    update: vi.fn(async (): Promise<SaveGitHubResult> => ({ kind: 'unchanged' })),
    startNew: vi.fn(async () => ({ projectId: 'project-1' })),
    publish: vi.fn(async () => ({ repo: 'draft' })),
    checkName: vi.fn(async () => ({ kind: 'free' as const })),
    runPreflight: vi.fn(async () => ({ ok: true, errors: [], warnings: [] })),
    ...overrides,
  };
}

/** Build hook input for the GitHub draft. */
function makeInput(deps: DraftSectionDeps): UseDraftSectionInput {
  return { project: forkDraft(), workspace: null, session: SESSION, owners: OWNERS, deps };
}

/** Render the hook output into the document. */
function Section(input: UseDraftSectionInput) {
  const section = useDraftSection(input);
  return <div>{section.action}{section.dialogs}</div>;
}

describe('SubmitPreviewBar', () => {
  it('shows the review label with Confirm and Back', () => {
    render(<SubmitPreviewBar onConfirm={vi.fn()} onBack={vi.fn()} />);
    expect(screen.getByText('Review your changes')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Confirm' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Back' })).toBeInTheDocument();
  });

  it('runs onConfirm when Confirm is clicked', () => {
    const onConfirm = vi.fn();
    render(<SubmitPreviewBar onConfirm={onConfirm} onBack={vi.fn()} />);
    fireEvent.click(screen.getByRole('button', { name: 'Confirm' }));
    expect(onConfirm).toHaveBeenCalledTimes(1);
  });

  it('runs onBack when Back is clicked', () => {
    const onBack = vi.fn();
    render(<SubmitPreviewBar onConfirm={vi.fn()} onBack={onBack} />);
    fireEvent.click(screen.getByRole('button', { name: 'Back' }));
    expect(onBack).toHaveBeenCalledTimes(1);
  });
});

describe('useDraftSection submit preview', () => {
  it('shows the preview bar with the forkBase diff base before Submit sends', async () => {
    const base = new Map([['blocks/intro.qmd', '# Introduction\nBase text.']]);
    const deps = makeDeps({ readForkBase: vi.fn(async () => base) });
    const mode = renderHook(() => useEditorMode());
    render(<Section {...makeInput(deps)} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Submit' }));
    expect(await screen.findByText('Review your changes')).toBeInTheDocument();
    await waitFor(() => expect(mode.result.current.diffBase).toEqual(base));
    expect(deps.readForkBase).toHaveBeenCalledWith(forkDraft(), 'fork-sha');
  });

  it('shows the preview bar with the forkBase diff base before Send update saves', async () => {
    const base = new Map([['blocks/intro.qmd', '# Introduction\nBase text.']]);
    const deps = makeDeps({
      load: vi.fn(async () => ({ status: { state: 'open' as const }, pendingSaves: 0 })),
      readForkBase: vi.fn(async () => base),
    });
    const mode = renderHook(() => useEditorMode());
    render(<Section {...makeInput(deps)} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Send update' }));
    expect(await screen.findByText('Review your changes')).toBeInTheDocument();
    await waitFor(() => expect(mode.result.current.diffBase).toEqual(base));
  });
});

describe('useDraftSection submit preview confirm and back', () => {
  it('runs the original submit and clears the diff base on Confirm', async () => {
    const base = new Map([['blocks/intro.qmd', '# Introduction\nBase text.']]);
    const deps = makeDeps({ readForkBase: vi.fn(async () => base) });
    const mode = renderHook(() => useEditorMode());
    render(<Section {...makeInput(deps)} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Submit' }));
    await waitFor(() => expect(mode.result.current.diffBase).toEqual(base));
    fireEvent.click(screen.getByRole('button', { name: 'Confirm' }));
    const dialog = await screen.findByRole('dialog', { name: 'Submit' });
    expect(mode.result.current.diffBase).toBeNull();
    fireEvent.change(screen.getByLabelText('What did you change?'), { target: { value: 'Fix the abstract' } });
    const submit = within(dialog).getByRole('button', { name: 'Submit' });
    await waitFor(() => expect(submit).toBeEnabled());
    fireEvent.click(submit);
    await waitFor(() =>
      expect(deps.send).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ title: 'Fix the abstract' })),
    );
  });

  it('clears the diff base without submitting on Back', async () => {
    const base = new Map([['blocks/intro.qmd', '# Introduction\nBase text.']]);
    const deps = makeDeps({ readForkBase: vi.fn(async () => base) });
    const mode = renderHook(() => useEditorMode());
    render(<Section {...makeInput(deps)} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Submit' }));
    await waitFor(() => expect(mode.result.current.diffBase).toEqual(base));
    fireEvent.click(screen.getByRole('button', { name: 'Back' }));
    await waitFor(() => expect(mode.result.current.diffBase).toBeNull());
    expect(screen.queryByText('Review your changes')).not.toBeInTheDocument();
    expect(screen.queryByRole('dialog', { name: 'Submit' })).not.toBeInTheDocument();
    expect(deps.send).not.toHaveBeenCalled();
  });
});
