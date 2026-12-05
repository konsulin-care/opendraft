/**
 * Workspace-backed review draft storage tests.
 */
import { MemoryWorkspace } from '@opendraft/workspace';
import { describe, expect, it } from 'vitest';

import { createWorkspaceDraftStorage } from './workspace-draft-storage';

const DIR = 'manuscripts/paper';
const DRAFT_PATH = `${DIR}/_review/.draft.json`;

describe('createWorkspaceDraftStorage', () => {
  it('persists the draft JSON at the manuscript review directory and reads it back', async () => {
    const workspace = new MemoryWorkspace();
    const storage = createWorkspaceDraftStorage(workspace, DIR);
    const raw = JSON.stringify({ version: 1, items: [] });

    await storage.set('ignored-key', raw);

    expect(await workspace.readFile(DRAFT_PATH)).toBe(raw);
    expect(await storage.get('another-key')).toBe(raw);
  });

  it('removes the draft file and returns null afterwards', async () => {
    const workspace = new MemoryWorkspace();
    const storage = createWorkspaceDraftStorage(workspace, DIR);
    await storage.set('ignored-key', '{"version":1}');

    await storage.delete('ignored-key');

    expect(await workspace.readFile(DRAFT_PATH)).toBeNull();
    expect(await storage.get('ignored-key')).toBeNull();
  });
});
