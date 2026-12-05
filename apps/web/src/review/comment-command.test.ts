// @vitest-environment jsdom
/**
 * Comment command tests: the block review wiring registers one handler per
 * editor view, triggering runs the handler for that view, and the Crepe
 * toolbar configuration exposes the review group's comment item.
 */
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it, vi } from 'vitest';
import type { EditorView } from '@milkdown/kit/prose/view';

import { registerCommentHandler, triggerComment } from './comment-command';

/** Minimal stand-in for a ProseMirror view; the registry keys by identity. */
function fakeView(): EditorView {
  return {} as EditorView;
}

describe('comment command', () => {
  it('calls the handler registered for the triggered view', () => {
    const view = fakeView();
    const handler = vi.fn();
    registerCommentHandler(view, handler);
    triggerComment(view);
    expect(handler).toHaveBeenCalledTimes(1);
    expect(handler).toHaveBeenCalledWith(view);
  });

  it('does nothing when no handler is registered for the view', () => {
    expect(() => triggerComment(fakeView())).not.toThrow();
  });

  it('stops calling the handler after unregistering', () => {
    const view = fakeView();
    const handler = vi.fn();
    const unregister = registerCommentHandler(view, handler);
    unregister();
    triggerComment(view);
    expect(handler).not.toHaveBeenCalled();
  });

  it('exposes the review group comment item in the Crepe toolbar config', () => {
    const source = readFileSync(
      resolve(dirname(fileURLToPath(import.meta.url)), '../components/crepe-config.ts'),
      'utf8',
    );
    expect(source).toContain("addGroup('review', 'Review')");
    expect(source).toContain("addItem('comment'");
    expect(source).toContain('triggerComment(ctx.get(editorViewCtx))');
  });
});
