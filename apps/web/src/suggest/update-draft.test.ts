/**
 * Banner update tests: a pushed draft delegates to the save pipeline, while an
 * unpushed draft commits the workspace and merges upstream without pushing.
 */
import { describe, expect, it, vi } from 'vitest';
import type { ProjectRecord, ProjectSourceGitHub } from '@opendraft/workspace';
import type { SaveGitHubResult } from './save';
import { updateDraft } from './update-draft';
import type { UpdateDraftDeps } from './update-draft';
import type { UpdateResult } from './update-from-default';

/** Build a GitHub draft source. */
function source(overrides: Partial<ProjectSourceGitHub> = {}): ProjectSourceGitHub {
  return {
    kind: 'github',
    owner: 'octocat',
    repo: 'draft',
    branch: 'od-octocat/paper',
    upstream: { owner: 'konsulin-care', repo: 'paper', defaultBranch: 'main' },
    private: false,
    pushed: true,
    syncedSha: 'synced-sha',
    digest: {},
    pullNumber: null,
    ...overrides,
  };
}

/** Build a project record around the draft source. */
function record(sourceValue: ProjectSourceGitHub): ProjectRecord {
  return {
    id: 'project-1',
    name: 'draft',
    source: sourceValue,
    createdAt: 1,
    lastOpenedAt: 1,
  };
}

function makeDeps(
  sourceValue: ProjectSourceGitHub,
  saveResult: SaveGitHubResult = { kind: 'saved', sha: 'next-sha' },
  updateResult: UpdateResult = { kind: 'updated', sha: 'merge-sha', upstreamSha: 'upstream-sha' },
): UpdateDraftDeps {
  return {
    registry: { get: vi.fn(async () => record(sourceValue)) },
    saveDraft: vi.fn(async () => saveResult),
    commitWorkspace: vi.fn(async () => 'wip-sha'),
    updateFromDefault: vi.fn(async () => updateResult),
  };
}

describe('updateDraft on a pushed draft', () => {
  it('delegates to saveDraft and reports the saved result as updated', async () => {
    const deps = makeDeps(source({ pushed: true }));

    const result = await updateDraft('project-1', deps);

    expect(result).toEqual({ kind: 'updated' });
    expect(deps.saveDraft).toHaveBeenCalledWith('project-1');
    expect(deps.commitWorkspace).not.toHaveBeenCalled();
    expect(deps.updateFromDefault).not.toHaveBeenCalled();
  });

  it('reports conflicted with the count of a conflicted save', async () => {
    const deps = makeDeps(source({ pushed: true }), {
      kind: 'conflicted',
      count: 3,
      sha: 'local-sha',
    });

    const result = await updateDraft('project-1', deps);

    expect(result).toEqual({ kind: 'conflicted', count: 3 });
    expect(deps.saveDraft).toHaveBeenCalledWith('project-1');
    expect(deps.updateFromDefault).not.toHaveBeenCalled();
  });

  it('reports current for an unchanged save and pending for a pending save', async () => {
    const current = await updateDraft(
      'project-1',
      makeDeps(source({ pushed: true }), { kind: 'unchanged' }),
    );
    const pending = await updateDraft(
      'project-1',
      makeDeps(source({ pushed: true }), { kind: 'pending', pendingSaves: 2 }),
    );

    expect(current).toEqual({ kind: 'current' });
    expect(pending).toEqual({ kind: 'pending' });
  });
});

describe('updateDraft on an unpushed draft', () => {
  it('commits the workspace then merges upstream and never calls saveDraft', async () => {
    const deps = makeDeps(source({ pushed: false, syncedSha: 'synced-sha' }));

    const result = await updateDraft('project-1', deps);

    expect(result).toEqual({ kind: 'updated' });
    expect(deps.commitWorkspace).toHaveBeenCalledWith(
      'project-1',
      'WIP: save edits before updating from main',
    );
    expect(deps.updateFromDefault).toHaveBeenCalledWith('project-1');
    expect(deps.saveDraft).not.toHaveBeenCalled();
  });

  it('maps a clean update to current and a conflicted update to a count', async () => {
    const current = await updateDraft(
      'project-1',
      makeDeps(source({ pushed: false }), { kind: 'unchanged' }, { kind: 'current' }),
    );
    const conflicted = await updateDraft(
      'project-1',
      makeDeps(source({ pushed: false }), { kind: 'unchanged' }, {
        kind: 'conflicted',
        count: 2,
      }),
    );

    expect(current).toEqual({ kind: 'current' });
    expect(conflicted).toEqual({ kind: 'conflicted', count: 2 });
  });
});
