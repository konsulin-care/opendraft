import { afterEach, describe, expect, it, vi } from 'vitest';

import { MemoryWorkspace } from '@opendraft/workspace';
import { parseSession } from '@opendraft/review';
import { loadReviewSessions, setTrustedSessions, trustedSessions } from './load-sessions';

vi.mock('@opendraft/review', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@opendraft/review')>();
  const passthrough = (text: string) => actual.parseSession(text);
  return { ...actual, parseSession: vi.fn(passthrough) };
});

/** Manuscript directory used by every fixture. */
const DIR = 'manuscripts/paper';

/** A valid session with one thread item fenced by a 40-hex base. */
function validSession(id: string, baseSuffix: string): string {
  return [
    'schema: opendraft/review@1',
    `base: ${'a'.repeat(36)}${baseSuffix}`,
    'items:',
    `  - id: ${id}`,
    '    file: blocks/_intro.qmd',
    '    start: 0',
    '    end: 1',
    '    exact: "B"',
    '    comment: "Consider tightening this sentence."',
    '    at: 2026-11-27T10:15:00Z',
    '',
  ].join('\n');
}

/**
 * Read the number of recorded parseSession calls for one text.
 *
 * @param text - Raw YAML content to count.
 * @returns Number of calls whose first argument equals `text`.
 */
function parseCallsFor(text: string): number {
  const mocked = vi.mocked(parseSession);
  return mocked.mock.calls.filter((call) => call[0] === text).length;
}

describe('loadReviewSessions', () => {
  it('returns parsed sessions with login and timestamp for valid _review files', async () => {
    const ws = new MemoryWorkspace();
    await ws.writeFile(
      `${DIR}/_review/20261127-101500-budi.yml`,
      validSession('budi-7k2f', '0001'),
    );
    const result = await loadReviewSessions(ws, DIR);

    expect(result.errors).toEqual([]);
    expect(result.sessions).toHaveLength(1);
    const [entry] = result.sessions;
    expect(entry.path).toBe(`${DIR}/_review/20261127-101500-budi.yml`);
    expect(entry.login).toBe('budi');
    expect(entry.timestamp).toBe('20261127-101500');
    expect(entry.session.schema).toBe('opendraft/review@1');
    expect(entry.session.items).toHaveLength(1);
  });

  it('skips an invalid session file and reports it with its path', async () => {
    const ws = new MemoryWorkspace();
    await ws.writeFile(
      `${DIR}/_review/20261127-101500-budi.yml`,
      validSession('budi-7k2f', '0002'),
    );
    await ws.writeFile(
      `${DIR}/_review/20261127-110000-ada.yml`,
      'schema: opendraft/review@1\nitems: []\n',
    );

    const result = await loadReviewSessions(ws, DIR);

    expect(result.sessions.map((entry) => entry.login)).toEqual(['budi']);
    expect(result.errors).toHaveLength(1);
    expect(result.errors[0].path).toBe(`${DIR}/_review/20261127-110000-ada.yml`);
    expect(result.errors[0].messages.length).toBeGreaterThan(0);
  });

  it('parses identical file content only once across calls', async () => {
    const content = validSession('budi-memo', '0003');
    const ws = new MemoryWorkspace();
    await ws.writeFile(`${DIR}/_review/20261127-101500-budi.yml`, content);
    await ws.writeFile(`${DIR}/_review/20261127-101501-budi.yml`, content);

    await loadReviewSessions(ws, DIR);
    await loadReviewSessions(ws, DIR);

    expect(parseCallsFor(content)).toBe(1);
  });
});

describe('loadReviewSessions trusted origin', () => {
  afterEach(() => setTrustedSessions(null));

  /** Write one valid session and return its path and content. */
  async function writeSession(): Promise<{ path: string; text: string; ws: MemoryWorkspace }> {
    const text = validSession('budi-origin', '0004');
    const path = `${DIR}/_review/20261127-101500-budi.yml`;
    const ws = new MemoryWorkspace();
    await ws.writeFile(path, text);
    return { path, text, ws };
  }

  it('tags every session trusted when no map is set', async () => {
    setTrustedSessions(null);
    const { ws } = await writeSession();

    const result = await loadReviewSessions(ws, DIR);
    expect(trustedSessions()).toBeNull();
    expect(result.sessions[0]?.origin).toBe('trusted');
  });

  it('tags a session trusted when its path and content match the map', async () => {
    const { path, text, ws } = await writeSession();
    setTrustedSessions(new Map([[path, text]]));

    const result = await loadReviewSessions(ws, DIR);

    expect(trustedSessions()?.get(path)).toBe(text);
    expect(result.sessions[0]?.origin).toBe('trusted');
  });

  it('tags a session pending when the map lacks its path', async () => {
    const { path, ws } = await writeSession();
    setTrustedSessions(new Map([[`${DIR}/_review/other.yml`, 'unused']]));

    const result = await loadReviewSessions(ws, DIR);

    expect(result.sessions[0]?.path).toBe(path);
    expect(result.sessions[0]?.origin).toBe('pending');
  });

  it('tags a session pending when the map holds different content', async () => {
    const { path, ws } = await writeSession();
    setTrustedSessions(new Map([[path, 'schema: opendraft/review@1\nitems: []\n']]));

    const result = await loadReviewSessions(ws, DIR);

    expect(result.sessions[0]?.origin).toBe('pending');
  });
});
