// @vitest-environment jsdom
/**
 * End-to-end outsider-fork demo flow.
 *
 * Boots the scenario through bootDemo against the real gitstub, renders the
 * real ReaderPage with real client functions and clicks the Edit action. The
 * read-only outsider must get a fork and draft the suggestion on it.
 */
import 'fake-indexeddb/auto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { workspaceManager } from '@opendraft/workspace';
import type { BootedDemo } from '../boot';
import { bootDemo, storagePrefixFor } from '../boot';
import { ACTIVE_PROJECT_KEY, projectRegistry } from '../../hooks/useProjects';
import { getSession, getSessionState } from '../../github/bff-client';
import { loadPublicSnapshot, resolveCommit } from '../../reader/github-public';
import { cloneViaRelay, loadRepo } from '../../reader/load-repo';
import { loadSnapshot, saveSnapshot } from '../../reader/reader-cache';
import { ReaderPage } from '../../reader/ReaderPage';
import type { ReaderPageDeps } from '../../reader/ReaderPage';

vi.mock('../../components/ManuscriptView', () => ({
  ManuscriptView: () => <div data-testid="manuscript-view" />,
}));

const SCENARIO_ID = 'outsider-fork';
const ROUTE = { owner: 'demo-lab', repo: 'paper' };
const BLOCK_PATH = 'manuscripts/paper/blocks/_001-introduction.qmd';
const BASE_TEXT = 'Coastal communities face rising seas and need evidence-based adaptation.';

/** Untouched localStorage backing captured before boot patches the window. */
let backing: Storage;

beforeEach(() => {
  backing = window.localStorage;
  backing.clear();
});

afterEach(() => {
  Object.defineProperty(window, 'localStorage', {
    value: backing,
    configurable: true,
    writable: true,
  });
  backing.clear();
  vi.restoreAllMocks();
});

/** Build ReaderPage dependencies from the real client functions plus a navigate spy. */
function makeDeps(): { deps: ReaderPageDeps; navigate: ReturnType<typeof vi.fn> } {
  const navigate = vi.fn();
  const deps: ReaderPageDeps = {
    loadRepo: (route, onPhase, options) =>
      loadRepo(
        route,
        {
          resolveCommit,
          loadPublicSnapshot,
          cache: { loadSnapshot, saveSnapshot },
          getSession: () => getSession(),
          cloneViaRelay,
        },
        onPhase,
        options,
      ),
    getSessionState: () => getSessionState(),
    logout: async () => undefined,
    convert: async () => {
      throw new Error('convert is not used by this flow');
    },
    register: async () => {
      throw new Error('register is not used by this flow');
    },
    navigate,
  };
  return { deps, navigate };
}

describe('outsider-fork demo flow', () => {
  it('forks demo-lab/paper and drafts the suggestion on the fork when Edit is clicked', async () => {
    const booted: BootedDemo = await bootDemo(SCENARIO_ID, window);
    try {
      const { deps, navigate } = makeDeps();
      render(<ReaderPage route={ROUTE} deps={deps} />);

      fireEvent.click(await screen.findByTestId('reader-action-icon', undefined, { timeout: 25000 }));

      await waitFor(
        () => {
          expect(window.localStorage.getItem(ACTIVE_PROJECT_KEY)).not.toBeNull();
        },
        { timeout: 25000 },
      );
      expect(await booted.gitstub.repos.has('demo-outsider', 'paper')).toBe(true);

      const activeId = window.localStorage.getItem(ACTIVE_PROJECT_KEY);
      expect(backing.getItem(`${storagePrefixFor(SCENARIO_ID)}${ACTIVE_PROJECT_KEY}`)).toBe(activeId);
      const project = await projectRegistry.get(activeId ?? '');
      expect(project).toBeDefined();
      expect(project?.source).toMatchObject({
        kind: 'github',
        owner: 'demo-outsider',
        repo: 'paper',
        pushed: false,
        pullNumber: null,
        upstream: { owner: 'demo-lab', repo: 'paper', defaultBranch: 'main' },
      });
      if (project?.source.kind === 'github') {
        expect(project.source.branch.startsWith('od-demo-outsider/')).toBe(true);
      }
      expect(navigate).toHaveBeenCalledWith('/');

      const workspace = await workspaceManager.get(project?.id ?? '');
      expect(await workspace.readFile('opendraft.yml')).not.toBeNull();
      expect(await workspace.readFile(BLOCK_PATH)).toContain(BASE_TEXT);
    } finally {
      booted.uninstall();
    }
  }, 30000);
});
