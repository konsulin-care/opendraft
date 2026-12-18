// @vitest-environment jsdom
/**
 * Resume-draft helper tests: the success path starts the scenario upstream
 * suggestion and stores the active project, while missing sessions and
 * non-editable plans are no-ops.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { BffSession, RepoPermissions } from '../github/bff-client';
import type { StartSuggestionInput, StartSuggestionResult } from '../suggest/start';
import type { Scenario } from './scenarios/types';
import { resumeScenarioDraft } from './resume-draft';

const SESSION: BffSession = {
  login: 'demo-contributor',
  id: 7,
  name: 'Demo Contributor',
  expiresAt: '2030-01-01T00:00:00Z',
};

/** Build repository permissions with fork-friendly defaults. */
function access(overrides: Partial<RepoPermissions> = {}): RepoPermissions {
  return {
    push: false,
    installed: true,
    defaultBranch: 'main',
    private: false,
    allowForking: true,
    viewerInstalledAll: true,
    ...overrides,
  };
}

/** Build a minimal demo scenario with the given repositories. */
function scenario(repos: Scenario['repos']): Scenario {
  return {
    id: 'contributor-submit',
    title: 'Contributor submit',
    description: 'Submit a suggestion.',
    group: 'suggest',
    goal: 'Open the contributor draft.',
    friction: 'happy',
    steps: [],
    persona: 'demo-contributor',
    startPath: '/demo-lab/paper',
    repos,
  };
}

/** Start stub returning the given project id. */
function startStub(projectId: string) {
  return vi.fn(
    async (_input: StartSuggestionInput): Promise<StartSuggestionResult> => ({
      projectId,
      resumed: 'remote',
    }),
  );
}

beforeEach(() => {
  localStorage.clear();
});

describe('resumeScenarioDraft success', () => {
  it('starts the upstream suggestion with the contributor plan and stores the project id', async () => {
    const start = startStub('project-42');
    const getAccess = vi.fn(async () => access());
    const storage = { setItem: vi.fn() };
    const repos = {
      'demo-lab/paper': { defaultBranch: 'main', files: {}, commits: [] },
      'other/repo': { defaultBranch: 'main', files: {}, commits: [] },
    } as never;

    const result = await resumeScenarioDraft(scenario(repos), {
      getSession: vi.fn(async () => SESSION),
      getAccess,
      start,
      storage,
    });

    expect(result).toBe('project-42');
    expect(getAccess).toHaveBeenCalledWith('demo-lab', 'paper');
    expect(start).toHaveBeenCalledWith({
      upstream: { owner: 'demo-lab', repo: 'paper' },
      session: SESSION,
      plan: 'fork',
      access: access(),
    });
    expect(storage.setItem).toHaveBeenCalledWith('opendraft:active-project', 'project-42');
    expect(localStorage.getItem('opendraft:active-project')).toBeNull();
  });
});

describe('resumeScenarioDraft no-op', () => {
  it('is a no-op when the viewer has no session', async () => {
    const start = vi.fn();
    const storage = { setItem: vi.fn() };

    const result = await resumeScenarioDraft(scenario({ 'demo-lab/paper': {} as never }), {
      getSession: vi.fn(async () => null),
      getAccess: vi.fn(async () => access({ push: true })),
      start,
      storage,
    });

    expect(result).toBeNull();
    expect(start).not.toHaveBeenCalled();
    expect(storage.setItem).not.toHaveBeenCalled();
  });

  it('is a no-op when the edit plan is neither branch nor fork', async () => {
    const start = vi.fn();
    const storage = { setItem: vi.fn() };

    const result = await resumeScenarioDraft(scenario({ 'demo-lab/paper': {} as never }), {
      getSession: vi.fn(async () => SESSION),
      getAccess: vi.fn(async () => access({ installed: false })),
      start,
      storage,
    });

    expect(result).toBeNull();
    expect(start).not.toHaveBeenCalled();
    expect(storage.setItem).not.toHaveBeenCalled();
  });
});
