/**
 * Shared jsdom gaps for the webapp test suite, loaded through
 * `setupFiles` in `vite.config.ts`.
 *
 * jsdom implements neither `IntersectionObserver` (Milkdown's code-block
 * node view creates one as soon as a fence renders) nor
 * `Range.prototype.getClientRects` (CodeMirror's measure loop calls it, so
 * without the stub every measure pass throws a TypeError). The observer is
 * only exported, never installed as a side effect: several tests exercise
 * the no-observer fallback, so a test opts in with
 * `vi.stubGlobal('IntersectionObserver', FakeIntersectionObserver)`.
 */
import { configure } from '@testing-library/react';

/**
 * Stand-in IntersectionObserver that reports every observed element as
 * intersecting on the next frame, so lazily mounted editors mount.
 */
export class FakeIntersectionObserver implements IntersectionObserver {
  readonly root: Element | Document | null = null;
  readonly rootMargin = '0px';
  readonly scrollMargin = '0px';
  readonly thresholds: ReadonlyArray<number> = [0];
  private readonly callback: IntersectionObserverCallback;
  private readonly targets: Element[] = [];

  constructor(callback: IntersectionObserverCallback) {
    this.callback = callback;
  }

  observe(target: Element): void {
    this.targets.push(target);
    const entry = { target, isIntersecting: true } as IntersectionObserverEntry;
    queueMicrotask(() => this.callback([entry], this));
  }

  unobserve(target: Element): void {
    const index = this.targets.indexOf(target);
    if (index >= 0) this.targets.splice(index, 1);
  }

  disconnect(): void {
    this.targets.length = 0;
  }

  takeRecords(): IntersectionObserverEntry[] {
    return [];
  }
}

// Files that opt into `// @vitest-environment node` load this setup too,
// where neither global exists.
if (typeof Range !== 'undefined' && !Range.prototype.getClientRects) {
  Range.prototype.getClientRects = () => [] as unknown as DOMRectList;
}

// Testing Library's 1 s default is the tightest deadline in the chain while
// vitest's testTimeout is 20 s, and pre-push runs the suite in parallel with
// the vite builds, so heavy editor mounts and repo clones overrun 1 s on a
// loaded machine. Five seconds matches the async budget App.test.tsx set
// per-file before this default was shared.
configure({ asyncUtilTimeout: 5000 });
