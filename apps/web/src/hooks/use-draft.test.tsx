// @vitest-environment jsdom
// Draft hook tests: load/focus refresh, busy tracking, merge hunks, notices and errors.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, renderHook, waitFor } from '@testing-library/react';
import type { ProjectRecord } from '@opendraft/workspace';
import type { ConflictHunk } from '@opendraft/manuscript';
import type { ConflictSession } from '../conflicts/session-store';
import { clearDiffBase, useEditorMode } from '../review/editor-mode';
import type { SaveGitHubResult } from '../suggest/save';
import type { SendSuggestionResult } from '../suggest/submit';
import type { UseDraftDeps } from './use-draft';
import { DRAFT_NOTICE_TIMEOUT_MS, useDraft } from './use-draft';
const PROJECT: ProjectRecord = {
  id: 'project-1', name: 'Draft', createdAt: 1, lastOpenedAt: 1,
  source: {
    kind: 'github', owner: 'octocat', repo: 'draft', branch: 'od-octocat/paper',
    upstream: { owner: 'konsulin-care', repo: 'draft', defaultBranch: 'main' },
    private: false, pushed: false, syncedSha: 'sync-sha', digest: {}, pullNumber: null,
  },
};
/** Build hook dependencies with inert defaults and spy hooks. */
function makeDeps(overrides: Partial<UseDraftDeps> = {}): UseDraftDeps {
  return {
    load: vi.fn(async () => ({ status: { state: 'draft' as const }, pendingSaves: 1 })),
    save: vi.fn(async (): Promise<SaveGitHubResult> => ({ kind: 'unchanged', sha: 'tip-sha', pushed: true })),
    send: vi.fn(async (): Promise<SendSuggestionResult> => ({ kind: 'closed', state: 'closed' })),
    update: vi.fn(async (): Promise<SaveGitHubResult> => ({ kind: 'unchanged', sha: 'tip-sha', pushed: true })),
    startNew: vi.fn(async () => ({ projectId: 'project-1' })),
    publish: vi.fn(async () => ({ repo: 'draft' })),
    ...overrides,
  };
}
/** Build a GitHub project that recorded a fork base when the draft started. */
function forkProject(): ProjectRecord {
  const source = PROJECT.source;
  if (source.kind !== 'github') throw new Error('expected a GitHub source');
  return { ...PROJECT, source: { ...source, forkBase: 'fork-sha' } };
}
/** Build a GitHub project record with a branch and push flag. */
function recordWith(branch: string, pushed: boolean): ProjectRecord {
  const source = PROJECT.source as Extract<ProjectRecord['source'], { kind: 'github' }>;
  return { ...PROJECT, source: { ...source, branch, pushed } };
}
/** Render the hook and wait until the initial load has finished. */
async function renderReady(deps: UseDraftDeps) {
  const rendered = renderHook(() => useDraft(PROJECT, deps));
  await waitFor(() => expect(rendered.result.current.loading).toBe(false));
  return rendered;
}
/** Render the hook under fake timers and flush the initial load promise. */
async function renderWithFakeTimers(deps: UseDraftDeps) {
  const rendered = renderHook(() => useDraft(PROJECT, deps));
  await act(async () => { await Promise.resolve(); });
  return rendered;
}
/** Advance fake timers and flush the resulting React updates. */
async function advance(ms: number): Promise<void> {
  await act(async () => { vi.advanceTimersByTime(ms); });
}
const HUNK: ConflictHunk = {
  id: 'hunk-1', path: 'manuscripts/paper/index.qmd',
  base: 'Base text.', local: 'My text.', remote: 'Their text.',
};
const SESSION: ConflictSession = {
  kind: 'save', baseSha: 'base-sha', localSha: 'local-sha', remoteSha: 'remote-sha',
  branch: 'od-octocat/paper', createdAt: '2026-01-01T00:00:00.000Z',
  merge: { files: [{ path: HUNK.path, segments: [{ kind: 'conflict', hunk: HUNK }] }], deleted: [] },
  authors: { [HUNK.path]: [{ name: 'Ava', timestamp: '2026-01-01T00:00:00.000Z' }] },
};

describe('useDraft loading', () => {
  it('loads the draft state on mount and derives the draft view', async () => {
    const deps = makeDeps();
    const { result } = await renderReady(deps);
    expect(deps.load).toHaveBeenCalledTimes(1);
    expect(deps.load).toHaveBeenCalledWith(PROJECT);
    expect(result.current.status).toEqual({ state: 'draft' });
    expect(result.current.pendingSaves).toBe(1);
    expect(result.current.view.primary).toBe('Submit');
    expect(result.current.view.chip).toBe('Draft · 1 save waiting to upload');
  });
  it('reloads the draft state on window focus', async () => {
    const deps = makeDeps();
    const { result } = await renderReady(deps);
    act(() => { window.dispatchEvent(new Event('focus')); });
    await waitFor(() => expect(deps.load).toHaveBeenCalledTimes(2));
    expect(result.current.loading).toBe(false);
  });
  it('does not poll the draft state on an interval', async () => {
    vi.useFakeTimers();
    try {
      const deps = makeDeps();
      renderHook(() => useDraft(PROJECT, deps));
      await act(async () => { await Promise.resolve(); });
      expect(deps.load).toHaveBeenCalledTimes(1);
      await advance(60_000);
      expect(deps.load).toHaveBeenCalledTimes(1);
    } finally { vi.useRealTimers(); }
  });
});

describe('useDraft change input', () => {
  it('forwards change flags and upstreamAhead to the draft view', async () => {
    const deps = makeDeps({ load: vi.fn(async () => ({ status: { state: 'draft' as const }, pendingSaves: 0 })) });
    const { result } = renderHook(() => useDraft(PROJECT, deps, 0, { changes: { sinceBase: false, sinceSync: null }, upstreamAhead: true }));
    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(result.current.view.primary).toBe('Update from main');
  });
});

describe('useDraft actions', () => {
  it('sets busy while saving and refreshes the state afterwards', async () => {
    let release!: (result: SaveGitHubResult) => void;
    const deps = makeDeps({
      save: vi.fn(() => new Promise<SaveGitHubResult>((resolve) => { release = resolve; })),
    });
    const { result } = await renderReady(deps);
    expect(deps.load).toHaveBeenCalledTimes(1);
    let pending!: Promise<void>;
    act(() => { pending = result.current.save(); });
    await waitFor(() => expect(result.current.busy).toBe(true));
    expect(deps.load).toHaveBeenCalledTimes(1);
    await act(async () => { release({ kind: 'saved', sha: 'next-sha' }); await pending; });
    await waitFor(() => expect(result.current.busy).toBe(false));
    expect(deps.load).toHaveBeenCalledTimes(2);
  });
  it('runs startNew and publish with busy tracking and a refresh', async () => {
    const deps = makeDeps();
    const { result } = await renderReady(deps);
    await act(async () => { await result.current.startNew(); });
    expect(deps.startNew).toHaveBeenCalledTimes(1);
    expect(result.current.busy).toBe(false);
    await act(async () => { await result.current.publish({ owner: 'octocat', repo: 'draft' }); });
    expect(deps.publish).toHaveBeenCalledWith(
      expect.objectContaining({ project: PROJECT }), { owner: 'octocat', repo: 'draft' },
    );
    expect(deps.load).toHaveBeenCalledTimes(3);
  });
});

describe('useDraft merge notice', () => {
  it('shows a merged notice naming the remote authors', async () => {
    const deps = makeDeps({
      save: vi.fn(async (): Promise<SaveGitHubResult> => ({
        kind: 'merged', sha: 'merge-sha', authors: ['Ava', 'Ben'],
      })),
    });
    const { result } = await renderReady(deps);
    await act(async () => { await result.current.save(); });
    expect(result.current.notice).toBe('Merged 2 changes from @Ava, @Ben');
  });
});

describe('useDraft conflict session', () => {
  it('exposes the session hunks and persists a decision by hunk id', async () => {
    const setDecision = vi.fn(async () => undefined);
    const deps = makeDeps({
      save: vi.fn(async (): Promise<SaveGitHubResult> => ({ kind: 'conflicted', count: 1, sha: 'local-sha' })),
      loadSession: vi.fn(async () => SESSION), setDecision,
    });
    const { result } = await renderReady(deps);
    await act(async () => { await result.current.save(); });
    expect(result.current.session).toEqual(SESSION);
    expect(result.current.conflictCount).toBe(1);
    await act(async () => { await result.current.resolveHunk(HUNK.id, { kind: 'local' }); });
    expect(setDecision).toHaveBeenCalledWith(PROJECT, HUNK.id, { kind: 'local' });
    expect(result.current.decisions[HUNK.id]).toEqual({ kind: 'local' });
    expect(result.current.conflictCount).toBe(0);
  });
  it('finishes the merge, clears the session and shows the merged notice', async () => {
    const finishMerge = vi.fn(async () => ({ kind: 'merged' as const, sha: 'merge-sha' }));
    const deps = makeDeps({ loadSession: vi.fn(async () => SESSION), finishMerge });
    const { result } = await renderReady(deps);
    expect(result.current.session).toEqual(SESSION);
    await act(async () => { await result.current.finishMerge(); });
    expect(finishMerge).toHaveBeenCalledTimes(1);
    expect(result.current.session).toBeNull();
    expect(result.current.notice).toBe('Merged 1 changes from @Ava');
  });
});

describe('useDraft change preview', () => {
  beforeEach(clearDiffBase);
  it('sets block files at forkBase as the diff base and clears it again', async () => {
    const base = new Map([['blocks/intro.qmd', '# Introduction\nBase text.']]);
    const readForkBase = vi.fn(async () => base);
    const project = forkProject();
    const deps = makeDeps({ readForkBase });
    const mode = renderHook(() => useEditorMode());
    const { result } = renderHook(() => useDraft(project, deps));
    await waitFor(() => expect(result.current.loading).toBe(false));
    await act(async () => { await result.current.showChanges(); });
    expect(readForkBase).toHaveBeenCalledWith(project, 'fork-sha');
    expect(result.current.showingChanges).toBe(true);
    expect(mode.result.current.diffBase).toEqual(base);
    await act(async () => { await result.current.showChanges(); });
    expect(result.current.showingChanges).toBe(false);
    expect(mode.result.current.diffBase).toBeNull();
  });
});

describe('useDraft notices', () => {
  it('clears the saved notice after four seconds', async () => {
    vi.useFakeTimers();
    try {
      const deps = makeDeps({
        save: vi.fn(async (): Promise<SaveGitHubResult> => ({ kind: 'saved', sha: 'next-sha' })),
      });
      const { result } = await renderWithFakeTimers(deps);
      await act(async () => { await result.current.save(); });
      expect(result.current.notice).toBe('Saved to GitHub');
      await advance(DRAFT_NOTICE_TIMEOUT_MS - 1);
      expect(result.current.notice).toBe('Saved to GitHub');
      await advance(1);
      expect(result.current.notice).toBeNull();
    } finally { vi.useRealTimers(); }
  });
  it('shows the pull request number in the sent notice and clears it', async () => {
    vi.useFakeTimers();
    try {
      const deps = makeDeps({
        send: vi.fn(async (): Promise<SendSuggestionResult> => ({
          kind: 'created', number: 7, url: 'https://github.com/konsulin-care/draft/pull/7',
        })),
      });
      const { result } = await renderWithFakeTimers(deps);
      await act(async () => { await result.current.send({ name: 'Paper' }); });
      expect(result.current.notice).toBe('Suggestion #7 sent');
      await advance(DRAFT_NOTICE_TIMEOUT_MS);
      expect(result.current.notice).toBeNull();
    } finally { vi.useRealTimers(); }
  });
});

describe('useDraft errors', () => {
  it('rejects send and records the error when the send dep throws', async () => {
    const deps = makeDeps({ send: vi.fn(async (): Promise<SendSuggestionResult> => { throw new Error('send failed'); }) });
    const { result } = await renderReady(deps);
    await act(async () => { await expect(result.current.send()).rejects.toThrow('send failed'); });
    expect(result.current.error).toBe('send failed');
    expect(result.current.busy).toBe(false);
  });
  it('rejects update and records the error when the update dep throws', async () => {
    const deps = makeDeps({ update: vi.fn(async (): Promise<SaveGitHubResult> => { throw new Error('update failed'); }) });
    const { result } = await renderReady(deps);
    await act(async () => { await expect(result.current.update()).rejects.toThrow('update failed'); });
    expect(result.current.error).toBe('update failed');
    expect(result.current.busy).toBe(false);
  });
  it('resolves save and records the error when the save dep throws', async () => {
    const deps = makeDeps({ save: vi.fn(async (): Promise<SaveGitHubResult> => { throw new Error('save failed'); }) });
    const { result } = await renderReady(deps);
    await act(async () => { await expect(result.current.save()).resolves.toBeUndefined(); });
    expect(result.current.error).toBe('save failed');
    expect(result.current.busy).toBe(false);
  });
});

describe('useDraft source reload', () => {
  it('calls onSourceChanged after a successful action and reloads from its record', async () => {
    const reloaded = recordWith('od-octocat/untitled-draft', false);
    const onSourceChanged = vi.fn(async () => reloaded);
    const deps = makeDeps({ onSourceChanged });
    const { result } = await renderReady(deps);
    await act(async () => { await result.current.save(); });
    expect(onSourceChanged).toHaveBeenCalledTimes(1);
    expect(deps.load).toHaveBeenLastCalledWith(reloaded);
    expect(result.current.error).toBeNull();
  });
});

describe('useDraft restart header', () => {
  it('shows Submit after a restart merge clears the deleted branch', async () => {
    const reloaded = recordWith('od-octocat/untitled-draft', false);
    const load = vi.fn(async (project: ProjectRecord) => {
      const s = project.source;
      const fresh = s.kind === 'github' && !s.pushed && s.branch === 'od-octocat/untitled-draft';
      return { status: { state: fresh ? 'local-only' as const : 'branch-deleted' as const }, pendingSaves: 0 };
    });
    const deps = makeDeps({ load, onSourceChanged: vi.fn(async () => reloaded) });
    const project = recordWith('od-octocat/paper', true);
    const { result } = renderHook(() => useDraft(project, deps));
    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(result.current.view.primary).toBe('Start a new draft');
    await act(async () => { await result.current.startNew(); });
    expect(result.current.view.primary).toBe('Submit');
    expect(result.current.view.chip).toBe('Draft');
  });
});

describe('useDraft skipped reload', () => {
  it('does not call onSourceChanged when an action throws', async () => {
    const onSourceChanged = vi.fn(async () => PROJECT);
    const send = vi.fn(async (): Promise<SendSuggestionResult> => { throw new Error('send failed'); });
    const { result } = await renderReady(makeDeps({ onSourceChanged, send }));
    await act(async () => { await expect(result.current.send()).rejects.toThrow('send failed'); });
    expect(onSourceChanged).not.toHaveBeenCalled();
  });
});
