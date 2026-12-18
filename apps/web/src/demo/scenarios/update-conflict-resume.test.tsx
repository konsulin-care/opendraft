// @vitest-environment jsdom
/**
 * Update-conflict draft resume guard.
 *
 * Boots the scenario with its real resumeScenarioDraft (no mocks). The
 * contributor's suggestion branch has to be imported and activated so the
 * editor opens the draft instead of an empty untitled local project.
 */
import 'fake-indexeddb/auto';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { workspaceManager } from '@opendraft/workspace';
import type { BootedDemo } from '../boot';
import { bootDemo, storagePrefixFor } from '../boot';
import { ACTIVE_PROJECT_KEY, projectRegistry } from '../../hooks/useProjects';

const SCENARIO_ID = 'update-conflict';
const BLOCK_PATH = 'manuscripts/paper/blocks/_001-introduction.qmd';
const SUGGESTION_TEXT = 'Suggestion: adaptation planning must centre affected households first.';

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
});

describe('update-conflict draft resume', () => {
  it('activates the contributor GitHub suggestion draft at boot', async () => {
    const booted: BootedDemo = await bootDemo(SCENARIO_ID, window);
    try {
      const activeId = window.localStorage.getItem(ACTIVE_PROJECT_KEY);
      expect(activeId).not.toBeNull();
      expect(backing.getItem(`${storagePrefixFor(SCENARIO_ID)}${ACTIVE_PROJECT_KEY}`)).toBe(
        activeId,
      );

      const project = await projectRegistry.get(activeId ?? '');
      expect(project?.name).not.toBe('Untitled project');
      expect(project?.source).toMatchObject({
        kind: 'github',
        owner: 'demo-lab',
        repo: 'paper',
        pushed: true,
        upstream: { owner: 'demo-lab', repo: 'paper' },
      });

      const workspace = await workspaceManager.get(project?.id ?? '');
      expect(await workspace.readFile(BLOCK_PATH)).toContain(SUGGESTION_TEXT);
    } finally {
      booted.uninstall();
    }
  }, 30000);
});
