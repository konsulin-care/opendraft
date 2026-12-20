// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, renderHook, waitFor } from '@testing-library/react';
import type { EditorCommands } from '../editor-commands/types';
import { UNAVAILABLE_COMMANDS } from '../editor-commands/loader';
import { useEditorCommands } from './useEditorCommands';

const mocks = vi.hoisted(() => ({
  loadMilkdownCommands: vi.fn(),
  loadSourceCommands: vi.fn(),
}));

vi.mock('../editor-commands/loader', () => ({
  UNAVAILABLE_COMMANDS: { canFormat: false, tag: 'unavailable' },
  loadMilkdownCommands: mocks.loadMilkdownCommands,
  loadSourceCommands: mocks.loadSourceCommands,
}));

/** Source view getter with no source surface mounted. */
const noSourceView = () => null;

interface Deferred<T> {
  promise: Promise<T>;
  resolve: (value: T) => void;
}

/** Promise with an externally controlled resolver. */
function deferred<T>(): Deferred<T> {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((res) => { resolve = res; });
  return { promise, resolve };
}

/** Fake command set with a tag identifying its mode. */
function commandSet(tag: string): EditorCommands {
  return { canFormat: tag === 'milkdown', tag } as unknown as EditorCommands;
}

afterEach(() => {
  cleanup();
  mocks.loadMilkdownCommands.mockReset();
  mocks.loadSourceCommands.mockReset();
});

describe('useEditorCommands', () => {
  it('never requests the milkdown command set in source mode', async () => {
    const source = commandSet('source');
    mocks.loadMilkdownCommands.mockResolvedValue(commandSet('milkdown'));
    mocks.loadSourceCommands.mockResolvedValue(source);

    const { result } = renderHook(() => useEditorCommands('source', noSourceView));
    await waitFor(() => expect(result.current).toBe(source));
    expect(mocks.loadMilkdownCommands).not.toHaveBeenCalled();
  });

  it('returns UNAVAILABLE_COMMANDS in source mode until the source set resolves', async () => {
    const pending = deferred<EditorCommands>();
    mocks.loadMilkdownCommands.mockResolvedValue(commandSet('milkdown'));
    mocks.loadSourceCommands.mockReturnValue(pending.promise);

    const { result } = renderHook(() => useEditorCommands('source', noSourceView));
    expect(result.current).toBe(UNAVAILABLE_COMMANDS);

    const source = commandSet('source');
    pending.resolve(source);
    await waitFor(() => expect(result.current).toBe(source));
  });

  it('requests the milkdown set and never the source set in wysiwyg mode', async () => {
    const milkdown = commandSet('milkdown');
    mocks.loadMilkdownCommands.mockResolvedValue(milkdown);
    mocks.loadSourceCommands.mockResolvedValue(commandSet('source'));

    const { result } = renderHook(() => useEditorCommands('wysiwyg', noSourceView));
    await waitFor(() => expect(result.current).toBe(milkdown));
    expect(mocks.loadSourceCommands).not.toHaveBeenCalled();
  });
});
