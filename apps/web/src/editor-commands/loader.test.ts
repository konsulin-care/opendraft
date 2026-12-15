// @vitest-environment jsdom
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { loadMilkdownCommands, loadSourceCommands, UNAVAILABLE_COMMANDS } from './loader';
import type { EditorCommands } from './types';

const mocks = vi.hoisted(() => ({
  milkdownFactory: vi.fn(),
  sourceFactory: vi.fn(),
}));

vi.mock('./milkdown-commands', () => ({
  createMilkdownCommands: (getEditor: unknown) => {
    mocks.milkdownFactory(getEditor);
    return { canFormat: true, tag: 'milkdown' } as unknown as EditorCommands;
  },
}));

vi.mock('./source-commands', () => ({
  createSourceCommands: (getView: unknown) => {
    mocks.sourceFactory(getView);
    return { canFormat: false, tag: 'source' } as unknown as EditorCommands;
  },
}));

const getView = () => null;

beforeEach(() => {
  mocks.milkdownFactory.mockClear();
  mocks.sourceFactory.mockClear();
});

describe('loadMilkdownCommands', () => {
  it('evaluates the command module once and returns the cached command set on repeat calls', async () => {
    const first = await loadMilkdownCommands();
    const second = await loadMilkdownCommands();

    expect(second).toBe(first);
    expect(mocks.milkdownFactory).toHaveBeenCalledTimes(1);
  });

  it('does not request the source command factory', async () => {
    await loadMilkdownCommands();

    expect(mocks.sourceFactory).not.toHaveBeenCalled();
  });
});

describe('loadSourceCommands', () => {
  it('caches one command set per view accessor and evaluates the module once', async () => {
    const first = await loadSourceCommands(getView);
    const second = await loadSourceCommands(getView);
    const other = await loadSourceCommands(() => null);

    expect(second).toBe(first);
    expect(other).not.toBe(first);
    expect(mocks.sourceFactory).toHaveBeenCalledTimes(2);
  });
});

describe('UNAVAILABLE_COMMANDS', () => {
  it('reports no formatting and an inactive state without throwing', () => {
    expect(UNAVAILABLE_COMMANDS.canFormat).toBe(false);
    expect(() => {
      UNAVAILABLE_COMMANDS.toggleBold();
      UNAVAILABLE_COMMANDS.setHeading(1);
    }).not.toThrow();
    expect(UNAVAILABLE_COMMANDS.activeState()).toMatchObject({
      bold: false,
      heading: 0,
    });
  });
});
