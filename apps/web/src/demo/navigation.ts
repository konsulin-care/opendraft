/**
 * Navigation adapter for the in-browser demo (`/@demo/<scenarioId>`).
 *
 * A scenario boots the real app under a URL prefix, so two navigation paths
 * have to be translated back into the demo: history calls that push an app
 * path, and plain anchor clicks whose href is an app path. Login and install
 * anchors never navigate in a demo; they open the persona switcher instead,
 * because the real GitHub OAuth flow cannot run inside gitstub.
 */

import { isDemoPath } from './base-path';

/** App paths that belong to the persona switcher, not to navigation. */
const AUTH_PATHS = new Set(['/@api/auth/login', '/@api/auth/install']);

/** Origin used when the window has no usable location. */
const FALLBACK_ORIGIN = 'http://demo.local';

/** History method signatures the adapter wraps. */
type HistoryMethod = (data: unknown, unused: string, url?: string | URL | null) => void;

/** Window subset the navigation adapter installs itself on. */
export interface DemoNavigationWindow {
  /** Location used to resolve and compare origins. */
  location: { href?: string; origin?: string; pathname: string };
  /** History whose push/replace calls are rewritten. */
  history: { pushState: HistoryMethod; replaceState: HistoryMethod };
  /** Document the capture-phase click listener is attached to. */
  document: Pick<Document, 'addEventListener' | 'removeEventListener'>;
}

/** Callbacks the navigation adapter needs from the demo shell. */
export interface DemoNavigationOptions {
  /** Open the persona switcher for login and install links. */
  onAuthLink: () => void;
}

/** Resolved origin of the demo window. */
function originOf(win: DemoNavigationWindow): string {
  return win.location.origin ?? new URL(win.location.href ?? FALLBACK_ORIGIN).origin;
}

/** Base URL used to resolve relative hrefs and history urls. */
function baseUrlOf(win: DemoNavigationWindow): string {
  return win.location.href ?? `${originOf(win)}${win.location.pathname}`;
}

/**
 * Prefix a path with the demo base exactly once.
 *
 * Paths already inside the demo namespace (`/@demo` and everything below it)
 * are returned unchanged: the demo index must stay reachable from inside a
 * scenario, otherwise Exit would land on `/@demo/<id>/@demo`.
 *
 * @param path - App path, usually starting with `/`.
 * @param base - Scenario base, `/@demo/<scenarioId>`.
 * @returns The prefixed path.
 */
function prefixPath(path: string, base: string): string {
  if (isDemoPath(path)) return path;
  if (path === base || path.startsWith(`${base}/`)) return path;
  return `${base}${path.startsWith('/') ? path : `/${path}`}`;
}

/**
 * Rewrite one history url argument when it targets the same origin.
 * @param url - Url passed to pushState/replaceState.
 * @param win - Window the adapter is installed on.
 * @param base - Scenario base to add.
 * @returns The url to store in history.
 */
function rewriteHistoryUrl(
  url: string | URL | null | undefined,
  win: DemoNavigationWindow,
  base: string,
): string | URL | null | undefined {
  if (url === null || url === undefined) return url;

  if (url instanceof URL) {
    if (url.origin !== originOf(win)) return url;
    const next = new URL(url.href);
    next.pathname = prefixPath(next.pathname, base);
    return next;
  }

  if (url.startsWith('//')) return url;
  if (url.startsWith('/')) {
    const split = url.search(/[?#]/);
    if (split === -1) return prefixPath(url, base);
    return `${prefixPath(url.slice(0, split), base)}${url.slice(split)}`;
  }
  if (!/^[a-z][a-z0-9+.-]*:/i.test(url)) return url;

  try {
    const resolved = new URL(url);
    if (resolved.origin !== originOf(win)) return url;
    resolved.pathname = prefixPath(resolved.pathname, base);
    return resolved.href;
  } catch {
    return url;
  }
}

/**
 * Wrap one history method so it prefixes demo-local urls.
 * @param method - Original history method.
 * @param win - Window the adapter is installed on.
 * @param base - Scenario base to add.
 * @returns Wrapped method with the original signature.
 */
function wrapHistoryMethod(
  method: HistoryMethod,
  win: DemoNavigationWindow,
  base: string,
): HistoryMethod {
  return (data, unused, url) => method.call(win.history, data, unused, rewriteHistoryUrl(url, win, base));
}

/** Click details the anchor handler reads. */
interface AnchorClick {
  /** Anchor whose href may be rewritten. */
  anchor: Element;
  /** Resolved absolute href. */
  url: URL;
  /** Raw href attribute. */
  rawHref: string;
}

/** Resolve the clicked anchor and its absolute target. */
function resolveAnchor(event: Event, win: DemoNavigationWindow): AnchorClick | null {
  const target = event.target as Element | null;
  if (!target || typeof target.closest !== 'function') return null;
  const anchor = target.closest('a[href]');
  if (!anchor) return null;

  const rawHref = anchor.getAttribute('href');
  if (rawHref === null || rawHref === '') return null;

  try {
    return { anchor, url: new URL(rawHref, baseUrlOf(win)), rawHref };
  } catch {
    return null;
  }
}

/**
 * Build the href that keeps navigation inside the demo.
 * @param url - Resolved anchor target.
 * @param rawHref - Raw href attribute of the anchor.
 * @param base - Scenario base to add.
 * @returns The rewritten href.
 */
function rewrittenHref(url: URL, rawHref: string, base: string): string {
  const prefix = prefixPath(url.pathname, base);
  if (/^https?:/i.test(rawHref)) return `${url.origin}${prefix}${url.search}${url.hash}`;
  return `${prefix}${url.search}${url.hash}`;
}

/** True when the click should not be intercepted (modifiers, new tab). */
function ignoresClick(event: Event, anchor: Element): boolean {
  const mouse = event as MouseEvent;
  if (typeof mouse.button === 'number' && mouse.button !== 0) return true;
  if (mouse.metaKey || mouse.ctrlKey || mouse.shiftKey || mouse.altKey) return true;
  if (anchor.hasAttribute('download')) return true;
  const target = anchor.getAttribute('target');
  return target !== null && target !== '' && target !== '_self';
}

/**
 * Install the demo navigation adapter on a window.
 *
 * `history.pushState` and `history.replaceState` get same-origin absolute paths
 * prefixed with `base` once, keeping search and hash. A capture-phase document
 * click listener rewrites same-origin anchors that point outside the base to
 * their prefixed path before the default navigation runs. Anchors to
 * `/@api/auth/login` and `/@api/auth/install` call `preventDefault()` and the
 * `onAuthLink` callback instead, so a demo opens the persona switcher.
 *
 * @param base - Scenario base, `/@demo/<scenarioId>`.
 * @param win - Window whose history and document are instrumented.
 * @param options - Demo shell callbacks.
 * @returns Uninstall function that restores history and removes the listener.
 */
export function installDemoNavigation(
  base: string,
  win: DemoNavigationWindow,
  options: DemoNavigationOptions,
): () => void {
  const originalPush = win.history.pushState;
  const originalReplace = win.history.replaceState;

  const onClick = (event: Event): void => {
    const clicked = resolveAnchor(event, win);
    if (!clicked) return;
    if (clicked.url.origin !== originOf(win)) return;

    if (AUTH_PATHS.has(clicked.url.pathname)) {
      event.preventDefault();
      options.onAuthLink();
      return;
    }

    if (ignoresClick(event, clicked.anchor)) return;
    if (
      clicked.url.pathname === base ||
      clicked.url.pathname.startsWith(`${base}/`)
    ) {
      return;
    }

    clicked.anchor.setAttribute('href', rewrittenHref(clicked.url, clicked.rawHref, base));
  };

  win.history.pushState = wrapHistoryMethod(originalPush, win, base);
  win.history.replaceState = wrapHistoryMethod(originalReplace, win, base);
  win.document.addEventListener('click', onClick, true);

  return () => {
    win.history.pushState = originalPush;
    win.history.replaceState = originalReplace;
    win.document.removeEventListener('click', onClick, true);
  };
}
