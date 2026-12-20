// @vitest-environment jsdom
/**
 * Body saver handle tests: `useBodySaver` returns one handle whose identity
 * survives read-only transitions, so an editor wired once always resolves the
 * current save target, and a handle captured while editable stops writing once
 * the body turns read-only.
 */
import { describe, expect, it, vi } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import type { RefObject } from 'react';
import { MemoryWorkspace } from '@opendraft/workspace';

import type { CrossrefIndexHandle } from '../crossref/use-crossref-index';
import type { BlockHeading } from './heading';
import { useBodySaver } from './read-only-context';
import type { WordCountSink } from './read-only-context';

/** Manuscript directory of the fixture. */
const DIR = 'manuscripts/demo';

/** Block file name of the fixture. */
const FILE = 'methods.qmd';

/** Workspace path of the fixture block file. */
const PATH = `${DIR}/blocks/${FILE}`;

/** Heading captured at load, reattached verbatim on every save. */
const HEADING: BlockHeading = { title: 'Methods', anchor: 'sec-methods', type: 'section' };

/** Autosave debounce of the shared saver plus the listener lag. */
const SAVE_WINDOW_MS = 1500;

/** Props of the rendered {@link useBodySaver} hook. */
interface SaverProps {
  ws: MemoryWorkspace;
  readOnly: boolean;
}

/**
 * Render the body saver hook over a fresh in-memory workspace.
 *
 * @param readOnly - Initial read-only state of the body.
 * @returns The rendered hook plus its workspace and props.
 */
function mountSaver(readOnly: boolean) {
  const ws = new MemoryWorkspace();
  const headingRef = { current: HEADING } as RefObject<BlockHeading>;
  const onWordCountRef: RefObject<WordCountSink> = { current: undefined };
  const crossrefsRef: RefObject<CrossrefIndexHandle | undefined> = { current: undefined };
  const hook = renderHook(
    ({ ws: workspace, readOnly: mode }: SaverProps) =>
      useBodySaver({
        ws: workspace,
        path: PATH,
        file: FILE,
        readOnly: mode,
        headingRef,
        onWordCountRef,
        crossrefsRef,
      }),
    { initialProps: { ws, readOnly } },
  );
  return { ws, hook };
}

describe('useBodySaver handle', () => {
  it('keeps one handle identity across a read-only flip', async () => {
    const { ws, hook } = mountSaver(false);
    const handle = hook.result.current;

    await act(async () => hook.rerender({ ws, readOnly: true }));

    expect(hook.result.current).toBe(handle);
  });

  it('drops schedules sent to a handle captured while editable', async () => {
    vi.useFakeTimers();
    try {
      const { ws, hook } = mountSaver(false);
      const write = vi.spyOn(ws, 'writeFile');
      const captured = hook.result.current;

      await act(async () => hook.rerender({ ws, readOnly: true }));
      captured.schedule('Body text edited.');
      await act(async () => {
        await vi.advanceTimersByTimeAsync(SAVE_WINDOW_MS);
      });

      expect(write).not.toHaveBeenCalled();
    } finally {
      vi.useRealTimers();
    }
  });
});

describe('useBodySaver heading spacing', () => {
  it('keeps one blank line after the heading when body has no leading newline', async () => {
    vi.useFakeTimers();
    try {
      const { ws, hook } = mountSaver(false);
      const write = vi.spyOn(ws, 'writeFile');

      hook.result.current.schedule('Body text edited.');
      await act(async () => {
        await vi.advanceTimersByTimeAsync(SAVE_WINDOW_MS);
      });

      expect(write).toHaveBeenCalledWith(PATH, '# Methods {#sec-methods .doco-section}\n\nBody text edited.\n');
    } finally {
      vi.useRealTimers();
    }
  });
});

describe('useBodySaver leading newline', () => {
  it('does not add a second blank line when body already starts with a newline', async () => {
    vi.useFakeTimers();
    try {
      const { ws, hook } = mountSaver(false);
      const write = vi.spyOn(ws, 'writeFile');

      hook.result.current.schedule('\nBody text edited.');
      await act(async () => {
        await vi.advanceTimersByTimeAsync(SAVE_WINDOW_MS);
      });

      expect(write).toHaveBeenCalledWith(PATH, '# Methods {#sec-methods .doco-section}\n\nBody text edited.\n');
    } finally {
      vi.useRealTimers();
    }
  });
});
