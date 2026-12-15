/**
 * Tests for the gitstub fetch interceptor.
 *
 * The interceptor must answer every gitstub-owned request itself and only let
 * unrelated URLs reach the original fetch.
 */

import { describe, expect, it, vi } from 'vitest';
import type { GitstubRequestHandler } from './interceptor';
import { installFetchInterceptor } from './interceptor';

/** Minimal window shape the interceptor accepts. */
interface TestWindow {
  /** Fetch function installed on the window. */
  fetch: typeof fetch;
  /** Document location used for same-origin resolution. */
  location: { href: string };
}

/** Build a window stub with a recording original fetch. */
function makeWindow(): TestWindow {
  return {
    fetch: vi.fn(async () => new Response('live')),
    location: { href: 'https://app.example/@demo/reader-public/' },
  };
}

/** Build a gitstub handler stub. */
function makeGitstub(
  respond: (request: Request) => Promise<Response | null> = async () => jsonOk('gitstub'),
): GitstubRequestHandler & { handle: ReturnType<typeof vi.fn> } {
  return { handle: vi.fn(respond) };
}

/** Build a JSON response. */
function jsonOk(body: string): Response {
  return new Response(body, { status: 200, headers: { 'Content-Type': 'application/json' } });
}

describe('installFetchInterceptor api routing', () => {
  it('answers same-origin /@api requests through gitstub', async () => {
    const win = makeWindow();
    const gitstub = makeGitstub();
    installFetchInterceptor(win, gitstub);

    const response = await win.fetch('/@api/auth/session');

    expect(await response.text()).toBe('gitstub');
    expect(gitstub.handle).toHaveBeenCalledTimes(1);
    const request = gitstub.handle.mock.calls[0][0] as Request;
    expect(request.url).toBe('https://app.example/@api/auth/session');
    expect(win.fetch).not.toBe(gitstub.handle);
  });

  it('answers unmatched /@api paths with gitstub not_found and never calls the original fetch', async () => {
    const win = makeWindow();
    const original = win.fetch as ReturnType<typeof vi.fn>;
    const gitstub = makeGitstub(async () => null);
    installFetchInterceptor(win, gitstub);

    const response = await win.fetch('/@api/does/not/exist');

    expect(response.status).toBe(404);
    await expect(response.json()).resolves.toEqual({ error: 'not_found' });
    expect(gitstub.handle).toHaveBeenCalledTimes(1);
    expect(original).not.toHaveBeenCalled();
  });
});

describe('installFetchInterceptor upstream routing', () => {
  it('answers api.github.com and raw.githubusercontent.com through gitstub', async () => {
    const win = makeWindow();
    const original = win.fetch as ReturnType<typeof vi.fn>;
    const gitstub = makeGitstub();
    installFetchInterceptor(win, gitstub);

    await win.fetch('https://api.github.com/repos/demo-lab/paper');
    await win.fetch('https://raw.githubusercontent.com/demo-lab/paper/main/opendraft.yml');

    expect(gitstub.handle).toHaveBeenCalledTimes(2);
    expect(original).not.toHaveBeenCalled();
  });

  it('passes any other URL to the original fetch unchanged', async () => {
    const win = makeWindow();
    const original = win.fetch as ReturnType<typeof vi.fn>;
    const gitstub = makeGitstub();
    installFetchInterceptor(win, gitstub);

    const init = { method: 'POST', headers: { 'X-Test': '1' } };
    const response = await win.fetch('https://example.com/data', init);
    expect(await response.text()).toBe('live');

    expect(original).toHaveBeenCalledWith('https://example.com/data', init);
    expect(gitstub.handle).not.toHaveBeenCalled();

    await win.fetch('/manifest.json');
    expect(original).toHaveBeenCalledTimes(2);
    expect(gitstub.handle).not.toHaveBeenCalled();
  });
});

describe('installFetchInterceptor lifecycle', () => {
  it('restores the original fetch on uninstall', async () => {
    const win = makeWindow();
    const original = win.fetch;
    const gitstub = makeGitstub();
    const uninstall = installFetchInterceptor(win, gitstub);

    expect(win.fetch).not.toBe(original);
    uninstall();
    expect(win.fetch).toBe(original);

    await win.fetch('/@api/auth/session');
    expect(gitstub.handle).not.toHaveBeenCalled();
  });
});
