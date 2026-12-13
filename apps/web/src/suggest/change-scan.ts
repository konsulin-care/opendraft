import type { ChangeTracker } from './change-tracker';

/** Minimal workspace surface used by the rescan. */
export interface ScanWorkspace {
  listAll(): Promise<string[]>;
  readFile(path: string): Promise<string | null>;
}

/** Rescan options. */
export interface RescanOptions {
  maxBytes?: number;
  timeoutMs?: number;
  full?: boolean;
  /** Paths present in the base/synced trees; missing ones are recorded as null. */
  knownPaths?: Iterable<string>;
}

const YIELD_EVERY = 50;

async function scan(tracker: ChangeTracker, ws: ScanWorkspace, o: RescanOptions): Promise<void> {
  const maxBytes = o.maxBytes ?? 100 * 1024;
  const paths = await ws.listAll();
  const present = new Set(paths);
  let n = 0;
  for (const path of paths) {
    if (++n % YIELD_EVERY === 0) await new Promise((r) => setTimeout(r, 0));
    const content = await ws.readFile(path);
    if (content === null) continue;
    if (!o.full && content.length > maxBytes) continue;
    await tracker.record(path, content);
  }
  for (const path of new Set(o.knownPaths ?? [])) {
    if (!present.has(path)) await tracker.record(path, null);
  }
}

/**
 * Rescan the workspace into the tracker, racing a timeout.
 * @param tracker change tracker to update
 * @param workspace workspace to list and read
 * @param options size limit, timeout, full flag and known base/synced paths
 * @returns 'done' when finished, 'timeout' otherwise (scan continues in background)
 */
export async function rescanChanges(
  tracker: ChangeTracker,
  workspace: ScanWorkspace,
  options: RescanOptions = {},
): Promise<'done' | 'timeout'> {
  const timeoutMs = options.timeoutMs ?? 3000;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const work = scan(tracker, workspace, options).then(() => 'done' as const);
  work.catch(() => undefined);
  const timeout = new Promise<'timeout'>((r) => {
    timer = setTimeout(() => r('timeout'), timeoutMs);
  });
  try {
    return await Promise.race([work, timeout]);
  } finally {
    clearTimeout(timer);
  }
}
