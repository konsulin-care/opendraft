// @vitest-environment jsdom
/**
 * ExportDialog tests: the default session selection, the markdown download and
 * the remembered export time that narrows the next default selection.
 */
import type { ReviewSession, Thread } from '@opendraft/review';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';

import { ExportDialog, exportStorageKey } from './ExportDialog';
import type { ExportStorage, ExportSessionEntry } from './ExportDialog';
import { downloadMarkdown, responseFileName } from './export-download';

/** Base commit SHA shared by fixtures. */
const BASE = 'a'.repeat(40);

/** Fixed "now" of every test. */
const NOW = new Date('2026-01-03T12:00:00Z');

/** Storage key of the fixture repository and manuscript. */
const KEY = exportStorageKey('budi/opendraft', 'intro');

/** In-memory storage standing in for `localStorage`. */
function memoryStorage(initial: Record<string, string> = {}): ExportStorage & {
  values: Map<string, string>;
} {
  const values = new Map(Object.entries(initial));
  return {
    values,
    getItem: (key) => values.get(key) ?? null,
    setItem: (key, value) => {
      values.set(key, value);
    },
  };
}

/** Build a session entry with a summary and optional verdict or request. */
function session(
  path: string,
  timestamp: string,
  summary: string,
  extras: Partial<ReviewSession> = {},
): ExportSessionEntry {
  return {
    path,
    timestamp,
    session: {
      schema: 'opendraft/review@1',
      base: BASE,
      summary,
      items: [],
      ...extras,
    },
  };
}

/** Three sessions, one per day. */
const SESSIONS: ExportSessionEntry[] = [
  session('manuscripts/intro/_review/20260101-100000-budi.yml', '20260101-100000', 'First pass'),
  session('manuscripts/intro/_review/20260102-100000-sari.yml', '20260102-100000', 'Second pass'),
  session('manuscripts/intro/_review/20260103-100000-budi.yml', '20260103-100000', 'Third pass'),
];

/** Two rounds, each opened by a request session. */
const ROUND_SESSIONS: ExportSessionEntry[] = [
  session('manuscripts/intro/_review/20260101-100000-budi.yml', '20260101-100000', 'Round one request', {
    request: { reviewers: ['sari'] },
  }),
  session('manuscripts/intro/_review/20260102-100000-sari.yml', '20260102-100000', 'Round one reply', {
    verdict: 'comment',
  }),
  session('manuscripts/intro/_review/20260103-100000-budi.yml', '20260103-100000', 'Round two request', {
    request: { reviewers: ['sari'] },
  }),
  session('manuscripts/intro/_review/20260104-100000-sari.yml', '20260104-100000', 'Round two reply', {
    verdict: 'approve',
  }),
];

/** One resolved point with a change commit, used for evidence links. */
const RESOLVED_THREADS: Thread[] = [
  {
    id: 'budi-7k2f',
    author: 'budi',
    kind: 'comment',
    file: 'blocks/_intro.qmd',
    start: 2,
    end: 3,
    exact: 'B',
    base: BASE,
    at: '2026-01-03T10:00:00Z',
    state: 'resolved',
    commit: 'c'.repeat(40),
    comment: 'Please explain this',
    replies: [],
  },
];

/** One open comment thread per reviewer. */
const THREADS: Thread[] = [
  {
    id: 'budi-7k2f',
    author: 'budi',
    kind: 'comment',
    file: 'blocks/_intro.qmd',
    start: 2,
    end: 3,
    exact: 'B',
    base: BASE,
    at: '2026-01-03T10:00:00Z',
    state: 'open',
    comment: 'Please explain this',
    replies: [],
  },
  {
    id: 'sari-3a1b',
    author: 'sari',
    kind: 'comment',
    file: 'blocks/_intro.qmd',
    base: BASE,
    at: '2026-01-02T09:00:00Z',
    state: 'open',
    comment: 'Tighten this section',
    replies: [],
  },
];

/** Checked session paths in the dialog. */
function checkedPaths(): string[] {
  return [...document.querySelectorAll<HTMLInputElement>('[data-testid="export-session-checkbox"]')]
    .filter((box) => box.checked)
    .map((box) => box.getAttribute('data-session-path') ?? '');
}

/** Render the dialog with deterministic time, storage and download. */
function renderDialog(options: {
  storage?: ExportStorage;
  sessions?: ExportSessionEntry[];
  threads?: Thread[];
  download?: (name: string, text: string) => void;
}) {
  const download = options.download ?? vi.fn();
  const view = render(
    <ExportDialog
      repo="budi/opendraft"
      manuscript="intro"
      sessions={options.sessions ?? SESSIONS}
      threads={options.threads ?? THREADS}
      blockOrder={['blocks/_intro.qmd']}
      storage={options.storage ?? memoryStorage()}
      download={download}
      now={() => NOW}
    />,
  );
  return { ...view, download };
}

beforeEach(() => {
  vi.restoreAllMocks();
});

describe('ExportDialog default selection', () => {
  it('preselects every session when the user never exported', () => {
    renderDialog({});
    expect(checkedPaths()).toEqual(SESSIONS.map((entry) => entry.path));
  });

  it('preselects only sessions since the last export', () => {
    const storage = memoryStorage({ [KEY]: '2026-01-02T10:00:00Z' });
    renderDialog({ storage });
    expect(checkedPaths()).toEqual([SESSIONS[2]!.path]);
  });

  it('lists the reviewer, date and summary of each session', () => {
    renderDialog({});
    const rows = [...document.querySelectorAll('[data-testid="export-session"]')];
    expect(rows).toHaveLength(3);
    expect(rows[0]).toHaveTextContent('budi');
    expect(rows[0]).toHaveTextContent('2026-01-01');
    expect(rows[0]).toHaveTextContent('First pass');
  });
});

describe('ExportDialog rounds', () => {
  it('preselects the latest round instead of the last-export selection', () => {
    const storage = memoryStorage({ [KEY]: '2026-01-05T00:00:00Z' });
    renderDialog({ sessions: ROUND_SESSIONS, storage });

    expect(checkedPaths()).toEqual([ROUND_SESSIONS[2]!.path, ROUND_SESSIONS[3]!.path]);
  });

  it('switches the preselection when another round is chosen', () => {
    renderDialog({ sessions: ROUND_SESSIONS });

    fireEvent.change(screen.getByTestId('export-round-select'), {
      target: { value: ROUND_SESSIONS[0]!.path },
    });

    expect(checkedPaths()).toEqual([ROUND_SESSIONS[0]!.path, ROUND_SESSIONS[1]!.path]);
  });
});

describe('ExportDialog preview', () => {
  it('shows the response letter of the selected round', () => {
    renderDialog({ sessions: ROUND_SESSIONS });

    const preview = screen.getByTestId('response-preview');
    expect(preview).toHaveTextContent('Round two request');
    expect(preview).toHaveTextContent('Round two reply');
    expect(preview).not.toHaveTextContent('Round one request');

    fireEvent.change(screen.getByTestId('export-round-select'), {
      target: { value: ROUND_SESSIONS[0]!.path },
    });

    expect(screen.getByTestId('response-preview')).toHaveTextContent('Round one request');
    expect(screen.getByTestId('response-preview')).not.toHaveTextContent('Round two request');
  });

  it('links a resolved point to the compare route of its change commit', () => {
    renderDialog({ sessions: ROUND_SESSIONS, threads: RESOLVED_THREADS });

    const commit = RESOLVED_THREADS[0]!.commit;
    const href = `${window.location.origin}/budi/opendraft/compare/${BASE}...${commit}?manuscript=intro`;
    expect(screen.getByTestId('response-preview')).toHaveTextContent(href);
  });
});

describe('ExportDialog download', () => {
  it('downloads the rendered response for the selected sessions', async () => {
    const { download } = renderDialog({});

    fireEvent.click(
      document.querySelector(
        '[data-testid="export-session-checkbox"][data-session-path="manuscripts/intro/_review/20260101-100000-budi.yml"]',
      )!,
    );
    fireEvent.click(screen.getByTestId('export-button'));

    await waitFor(() => expect(download).toHaveBeenCalledTimes(1));
    const [name, text] = vi.mocked(download).mock.calls[0]!;
    expect(name).toBe('response-to-reviewers-intro-20260103.md');
    expect(text).toContain('# Response to reviewers');
    expect(text).toContain('Second pass');
    expect(text).toContain('Third pass');
    expect(text).not.toContain('First pass');
    expect(text).toContain('Please explain this');
  });

  it('records the export time so the next default starts after it', async () => {
    const storage = memoryStorage();
    renderDialog({ storage });

    fireEvent.click(screen.getByTestId('export-button'));

    await waitFor(() => expect(storage.values.get(KEY)).toBe('2026-01-03T12:00:00Z'));
  });

  it('disables export while no session is selected', () => {
    renderDialog({ storage: memoryStorage({ [KEY]: '2026-02-01T00:00:00Z' }) });
    expect(screen.getByTestId('export-button')).toBeDisabled();
  });
});

describe('downloadMarkdown', () => {
  it('builds a date-stamped markdown file and triggers the download', () => {
    expect(responseFileName('intro', NOW)).toBe('response-to-reviewers-intro-20260103.md');

    const createObjectURL = vi.fn((_blob: Blob) => 'blob:opendraft');
    const revokeObjectURL = vi.fn((_url: string) => undefined);
    Object.defineProperty(URL, 'createObjectURL', { configurable: true, value: createObjectURL });
    Object.defineProperty(URL, 'revokeObjectURL', { configurable: true, value: revokeObjectURL });
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => undefined);

    downloadMarkdown('response.md', '# Response to reviewers\n');

    expect(createObjectURL).toHaveBeenCalledTimes(1);
    const blob = createObjectURL.mock.calls[0]![0] as unknown as Blob;
    expect(blob.type).toContain('text/markdown');
    expect(click).toHaveBeenCalledTimes(1);
    expect(revokeObjectURL).toHaveBeenCalledWith('blob:opendraft');
  });
});
