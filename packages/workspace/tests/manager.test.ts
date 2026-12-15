import { describe, it, expect, beforeEach } from 'vitest';
import 'fake-indexeddb/auto';
import { indexedDB } from 'fake-indexeddb';
import { workspaceManager, WorkspaceManager } from '../src/manager.js';
import { workspaceDbName } from '../src/db-names.js';
import { IndexedDBWorkspace } from '../src/indexeddb.js';

describe('WorkspaceManager', () => {
  let manager: WorkspaceManager;

  beforeEach(() => {
    manager = new WorkspaceManager();
  });

  it('get() creates new workspace, refCount=1', async () => {
    const ws = await manager.get('test-workspace-1');
    expect(ws).toBeInstanceOf(IndexedDBWorkspace);
    expect(manager.has('test-workspace-1')).toBe(true);
  });

  it('second get() returns same instance, refCount=2', async () => {
    const ws1 = await manager.get('test-workspace-2');
    const ws2 = await manager.get('test-workspace-2');
    expect(ws1).toBe(ws2);
  });

  it('release() decrements refCount, closes at 0', async () => {
    await manager.get('test-workspace-3');
    manager.release('test-workspace-3');
    // After release, workspace should be closed (can't easily test internal state)
    // But we can verify the manager no longer has it
    expect(manager.has('test-workspace-3')).toBe(false);
  });

  it('closeAll() closes all workspaces, clears map', async () => {
    await manager.get('ws-a');
    await manager.get('ws-b');
    expect(manager.has('ws-a')).toBe(true);
    expect(manager.has('ws-b')).toBe(true);
    await manager.closeAll();
    expect(manager.has('ws-a')).toBe(false);
    expect(manager.has('ws-b')).toBe(false);
  });

  it('has() returns true for tracked workspaces', async () => {
    expect(manager.has('unknown')).toBe(false);
    await manager.get('known');
    expect(manager.has('known')).toBe(true);
  });
});

describe('WorkspaceManager observed adapters', () => {
  it('two get() calls share subscribers', async () => {
    const manager = new WorkspaceManager();
    const ws1 = await manager.get('test-workspace-shared');
    const ws2 = await manager.get('test-workspace-shared');
    const seen: Array<[string, string | null]> = [];
    ws1.subscribe((p, c) => seen.push([p, c]));
    await ws2.writeFile('a.md', 'a');
    expect(seen).toEqual([['a.md', 'a']]);
  });
});

describe('WorkspaceManager ref counting', () => {
  let manager: WorkspaceManager;

  beforeEach(() => {
    manager = new WorkspaceManager();
  });

  it('shares one instance between concurrent get() calls', async () => {
    const [first, second] = await Promise.all([
      manager.get('concurrent-ws'),
      manager.get('concurrent-ws'),
    ]);

    expect(first).toBe(second);
    manager.release('concurrent-ws');
    manager.release('concurrent-ws');
  });

  it('keeps the workspace open while a reference is held', async () => {
    const ws = await manager.get('held-ws');
    await ws.writeFile('a.md', 'a');
    await manager.get('held-ws');

    manager.release('held-ws');

    expect(manager.has('held-ws')).toBe(true);
    await expect(ws.listAll()).resolves.toEqual(['a.md']);
    manager.release('held-ws');
  });

  it('ignores a release for an unknown id', async () => {
    manager.release('never-opened');

    const ws = await manager.get('never-opened');
    await expect(ws.listAll()).resolves.toEqual([]);
    manager.release('never-opened');
  });
});

describe('WorkspaceManager.destroy', () => {
  let manager: WorkspaceManager;

  beforeEach(() => {
    manager = new WorkspaceManager();
  });

  it('drops the workspace and deletes its database', async () => {
    const ws = await manager.get('x');
    await ws.writeFile('hello.md', 'hi');

    await manager.destroy('x');

    expect(manager.has('x')).toBe(false);
    const names = (await indexedDB.databases()).map((db: { name?: string }) => db.name);
    expect(names).not.toContain(workspaceDbName('x'));

    const fresh = await manager.get('x');
    expect(await fresh.listAll()).toEqual([]);
    manager.release('x');
  });
});

describe('workspaceManager singleton', () => {
  it('is exported and usable', async () => {
    const ws = await workspaceManager.get('singleton-test');
    expect(ws).toBeInstanceOf(IndexedDBWorkspace);
    workspaceManager.release('singleton-test');
  });
});