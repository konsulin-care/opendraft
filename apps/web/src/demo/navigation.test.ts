/**
 * Demo navigation adapter: history prefixing, anchor rewriting and the
 * persona-switcher hooks for login/install links.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { DemoNavigationWindow } from './navigation';
import { installDemoNavigation } from './navigation';

/** Scenario base used by every case. */
const BASE = '/@demo/reader-public';

/** Installed uninstall functions to clean up after each case. */
const uninstallers: Array<() => void> = [];

/** Stub window over the real jsdom history and document. */
function makeWindow(): DemoNavigationWindow {
  return {
    location: window.location,
    history: window.history,
    document: window.document,
  };
}

/** Install the adapter on the jsdom window and track the uninstall. */
function install(onAuthLink: () => void = vi.fn()): DemoNavigationWindow {
  const win = makeWindow();
  uninstallers.push(installDemoNavigation(BASE, win, { onAuthLink }));
  return win;
}

/** Create an anchor in the document and return it. */
function anchor(href: string): HTMLAnchorElement {
  const element = document.createElement('a');
  element.setAttribute('href', href);
  element.textContent = href;
  document.body.appendChild(element);
  return element;
}

/** Dispatch a bubbling, cancelable click that does not navigate in jsdom. */
function click(element: HTMLElement): MouseEvent {
  const event = new MouseEvent('click', { bubbles: true, cancelable: true });
  element.dispatchEvent(event);
  return event;
}

beforeEach(() => {
  document.body.innerHTML = '';
  window.history.replaceState({}, '', '/@demo/reader-public/');
});

afterEach(() => {
  while (uninstallers.length > 0) uninstallers.pop()?.();
  vi.restoreAllMocks();
  document.body.innerHTML = '';
});

describe('history prefixing', () => {
  it('prefixes same-origin absolute paths with the demo base once', () => {
    const push = vi.spyOn(window.history, 'pushState');
    const replace = vi.spyOn(window.history, 'replaceState');
    const win = install();

    win.history.pushState({ page: 1 }, '', '/demo-lab/repo/blob/main/README.md');
    win.history.replaceState(null, '', '/demo-lab/repo/edit?file=a.md#top');

    expect(push).toHaveBeenCalledWith({ page: 1 }, '', `${BASE}/demo-lab/repo/blob/main/README.md`);
    expect(replace).toHaveBeenCalledWith(null, '', `${BASE}/demo-lab/repo/edit?file=a.md#top`);
  });

  it('leaves paths that already carry the base untouched', () => {
    const push = vi.spyOn(window.history, 'pushState');
    const win = install();

    win.history.pushState({}, '', `${BASE}/demo-lab/repo`);
    win.history.pushState({}, '', BASE);

    expect(push).toHaveBeenNthCalledWith(1, {}, '', `${BASE}/demo-lab/repo`);
    expect(push).toHaveBeenNthCalledWith(2, {}, '', BASE);
  });

  it('passes the demo index through unchanged', () => {
    const push = vi.spyOn(window.history, 'pushState');
    const win = install();

    win.history.pushState({}, '', '/@demo');

    expect(push).toHaveBeenCalledWith({}, '', '/@demo');
  });
});

describe('history url filtering', () => {
  it('keeps foreign origins and null urls unchanged', () => {
    const calls: unknown[][] = [];
    const win: DemoNavigationWindow = {
      location: { href: 'http://localhost/@demo/reader-public/', pathname: '/@demo/reader-public/' },
      history: {
        pushState: (...args) => calls.push(args),
        replaceState: () => undefined,
      },
      document: window.document,
    };
    uninstallers.push(installDemoNavigation(BASE, win, { onAuthLink: vi.fn() }));

    win.history.pushState({}, '', 'https://example.com/elsewhere');
    win.history.pushState({}, '');

    expect(calls).toEqual([
      [{}, '', 'https://example.com/elsewhere'],
      [{}, '', undefined],
    ]);
  });

  it('restores the original history methods on uninstall', () => {
    const originalPush = window.history.pushState;
    const originalReplace = window.history.replaceState;
    const win = makeWindow();
    const uninstall = installDemoNavigation(BASE, win, { onAuthLink: vi.fn() });

    expect(win.history.pushState).not.toBe(originalPush);
    uninstall();

    expect(win.history.pushState).toBe(originalPush);
    expect(win.history.replaceState).toBe(originalReplace);
  });
});

describe('anchor rewriting', () => {
  it('rewrites a same-origin anchor outside the base to the prefixed path', () => {
    install();
    const link = anchor('/demo-lab/repo/blob/main/README.md?plain=1#L3');

    click(link);

    expect(link.getAttribute('href')).toBe(
      `${BASE}/demo-lab/repo/blob/main/README.md?plain=1#L3`,
    );
  });

  it('rewrites an absolute same-origin anchor and keeps it absolute', () => {
    install();
    const link = anchor(`${window.location.origin}/demo-lab/repo`);

    click(link);

    expect(new URL(link.getAttribute('href') ?? '', window.location.origin).pathname).toBe(
      `${BASE}/demo-lab/repo`,
    );
  });

  it('leaves anchors already under the base and foreign origins alone', () => {
    install();
    const inside = anchor(`${BASE}/demo-lab/repo`);
    const foreign = anchor('https://example.com/demo-lab/repo');

    click(inside);
    click(foreign);

    expect(inside.getAttribute('href')).toBe(`${BASE}/demo-lab/repo`);
    expect(foreign.getAttribute('href')).toBe('https://example.com/demo-lab/repo');
  });

  it('leaves the demo index anchor alone so Exit reaches /@demo', () => {
    install();
    const exit = anchor('/@demo');

    click(exit);

    expect(exit.getAttribute('href')).toBe('/@demo');
  });
});

describe('persona switcher links', () => {
  it('opens the persona switcher instead of navigating for login', () => {
    const onAuthLink = vi.fn();
    install(onAuthLink);
    const link = anchor('/@api/auth/login?return_to=%2Fdemo-lab%2Frepo');

    const event = click(link);

    expect(onAuthLink).toHaveBeenCalledTimes(1);
    expect(event.defaultPrevented).toBe(true);
    expect(link.getAttribute('href')).toBe('/@api/auth/login?return_to=%2Fdemo-lab%2Frepo');
  });

  it('opens the persona switcher instead of navigating for install', () => {
    const onAuthLink = vi.fn();
    install(onAuthLink);
    const link = anchor('/@api/auth/install?return_to=%2Fdemo-lab%2Frepo');

    const event = click(link);

    expect(onAuthLink).toHaveBeenCalledTimes(1);
    expect(event.defaultPrevented).toBe(true);
  });

  it('stops intercepting clicks after uninstall', () => {
    const onAuthLink = vi.fn();
    const win = makeWindow();
    const uninstall = installDemoNavigation(BASE, win, { onAuthLink });
    const link = anchor('/@api/auth/login');

    uninstall();
    const event = click(link);

    expect(onAuthLink).not.toHaveBeenCalled();
    expect(event.defaultPrevented).toBe(false);
  });
});
