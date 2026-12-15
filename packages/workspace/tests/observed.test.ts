import { describe, it, expect } from 'vitest';
import { MemoryWorkspace } from '../src/memory.js';
import { observeWorkspace, isObservedWorkspace } from '../src/observed.js';

describe('observeWorkspace', () => {
  it('notifies writes after the content is readable', async () => {
    const ws = observeWorkspace(new MemoryWorkspace());
    const seen: Array<[string, string | null, string | null]> = [];
    const reads: Promise<void>[] = [];
    const record = async (path: string, content: string | null): Promise<void> => {
      seen.push([path, content, await ws.readFile(path)]);
    };
    ws.subscribe((path, content) => {
      reads.push(record(path, content));
    });
    await ws.writeFile('a.md', 'hi');
    await Promise.all(reads);
    expect(seen).toEqual([['a.md', 'hi', 'hi']]);
    expect(isObservedWorkspace(ws)).toBe(true);
    expect(isObservedWorkspace(new MemoryWorkspace())).toBe(false);
  });

  it('notifies deletes with null and stops after unsubscribe', async () => {
    const ws = observeWorkspace(new MemoryWorkspace());
    const seen: Array<[string, string | null]> = [];
    const off = ws.subscribe((p, c) => seen.push([p, c]));
    await ws.writeFile('a.md', 'x');
    await ws.deleteFile('a.md');
    off();
    await ws.writeFile('b.md', 'y');
    expect(seen).toEqual([['a.md', 'x'], ['a.md', null]]);
  });
});
