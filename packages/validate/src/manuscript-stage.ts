import { parse } from 'yaml';
import { checkMetadata, validateAssembly, validateManuscript } from '@opendraft/schema';
import type { PublishFileKey } from '@opendraft/schema';
import type { WorkspaceAdapter } from '@opendraft/workspace';
import { checkCitekeys } from './citekeys.js';
import type { Finding, ValidateOptions } from './types.js';

const META_FILES: ReadonlyArray<[PublishFileKey, string]> = [
  ['frontmatter', '_frontmatter.yml'],
  ['author', '_author.yml'],
  ['abstract', '_abstract.yml'],
];

/**
 * Check one manuscript's assembly (article.qmd vs blocks/) and citekeys.
 *
 * @param ws - Workspace to read from.
 * @param mpath - Project-relative manuscript directory.
 * @returns Findings located at the manuscript files; empty when no article.qmd.
 */
export async function checkManuscriptAssembly(
  ws: WorkspaceAdapter,
  mpath: string,
): Promise<Finding[]> {
  const out: Finding[] = [];
  const assembly = await ws.readFile(`${mpath}/article.qmd`);
  if (assembly === null) return out;
  const files = (await ws.listFiles(`${mpath}/blocks`)).filter((f) => f.endsWith('.qmd'));
  const blockFiles: Record<string, string> = {};
  for (const f of files) {
    const text = await ws.readFile(`${mpath}/blocks/${f}`);
    if (text !== null) blockFiles[`blocks/${f}`] = text;
  }
  const result = validateAssembly({ assembly, blockFiles, files });
  const push = (
    level: 'error' | 'warning',
    e: { path: string; message: string; code?: string },
  ): void => {
    out.push({
      level,
      location: `${mpath}/article.qmd`,
      path: e.path,
      message: e.message,
      code: e.code,
      stage: 'assembly',
    });
  };
  for (const e of result.errors) push('error', e);
  for (const e of result.warnings) push('warning', e);
  for (const c of await checkCitekeys(ws, mpath, assembly, blockFiles)) {
    out.push({
      level: 'error',
      location: c.location,
      path: 'citekeys',
      message: c.message,
      code: c.message.startsWith('Failed to parse bibliography') ? 'OD402' : 'OD401',
      stage: 'citekeys',
    });
  }
  return out;
}

interface MetaDocs {
  docs: Record<string, unknown>;
  parseErrors: Partial<Record<PublishFileKey, string>>;
  findings: Finding[];
}

async function loadMetaDocs(ws: WorkspaceAdapter, path: string): Promise<MetaDocs> {
  const docs: Record<string, unknown> = {};
  const parseErrors: Partial<Record<PublishFileKey, string>> = {};
  const findings: Finding[] = [];
  for (const [key, file] of META_FILES) {
    const text = await ws.readFile(`${path}/${file}`);
    if (text === null) continue;
    try {
      docs[key] = parse(text);
    } catch (e) {
      parseErrors[key] = e instanceof Error ? e.message : String(e);
      findings.push({
        level: 'error',
        location: `${path}/${file}`,
        path: key,
        message: `invalid YAML: ${parseErrors[key]}`,
        code: 'OD202',
        stage: 'metadata',
      });
    }
  }
  return { docs, parseErrors, findings };
}

function metaLevel(level: string, release: boolean): Finding['level'] {
  if (level === 'commit') return 'error';
  if (level === 'publish' && release) return 'error';
  return 'warning';
}

interface MetaContext {
  id: string;
  path: string;
  release: boolean;
  docs: Record<string, unknown>;
  parseErrors: Partial<Record<PublishFileKey, string>>;
}

function metadataIssueFindings(ctx: MetaContext): Finding[] {
  const findings: Finding[] = [];
  const input = { ...ctx.docs, manuscriptId: ctx.id, parseErrors: ctx.parseErrors };
  for (const issue of checkMetadata(input)) {
    const file = META_FILES.find(([k]) => issue.path.startsWith(k))?.[1] ?? '_frontmatter.yml';
    findings.push({
      level: metaLevel(issue.level, ctx.release),
      location: `${ctx.path}/${file}`,
      path: issue.path,
      message: issue.message,
      code: issue.code,
      stage: 'metadata',
    });
  }
  return findings;
}

async function metadataFindings(
  ws: WorkspaceAdapter,
  id: string,
  path: string,
  release: boolean,
): Promise<Finding[]> {
  const findings: Finding[] = [];
  const names = await ws.listFiles(path);
  for (const e of validateManuscript(id, names).errors) {
    findings.push({
      level: 'error',
      location: path,
      path: e.path,
      message: e.message,
      code: e.code,
      stage: 'metadata',
    });
  }
  const { docs, parseErrors, findings: parseFindings } = await loadMetaDocs(ws, path);
  findings.push(...parseFindings);
  findings.push(...metadataIssueFindings({ id, path, release, docs, parseErrors }));
  return findings;
}

/**
 * List the manuscripts registered in opendraft.yml.
 *
 * @param ws - Workspace to read from.
 * @param manuscriptId - Optional id to keep; all entries are returned when omitted.
 * @returns Registered id/path pairs, filtered to the requested id when given.
 */
export async function manuscriptEntries(
  ws: WorkspaceAdapter,
  manuscriptId?: string,
): Promise<Array<{ id: string; path: string }>> {
  const raw = await ws.readFile('opendraft.yml');
  if (raw === null) return [];
  let cfg: unknown;
  try {
    cfg = parse(raw);
  } catch {
    return [];
  }
  const list = (cfg as { manuscripts?: unknown } | null)?.manuscripts;
  if (!Array.isArray(list)) return [];
  const out: Array<{ id: string; path: string }> = [];
  for (const m of list as Array<{ id?: unknown; path?: unknown }>) {
    if (typeof m?.id === 'string' && typeof m?.path === 'string') {
      out.push({ id: m.id, path: m.path.replace(/\/+$/, '') });
    }
  }
  return manuscriptId === undefined ? out : out.filter((entry) => entry.id === manuscriptId);
}

/**
 * Validate the manuscripts listed in opendraft.yml.
 *
 * @param ws - Workspace to read from.
 * @param options - Release escalation plus an optional manuscript id to scope to.
 * @returns Findings for the manuscript stage.
 */
export async function validateManuscriptStage(
  ws: WorkspaceAdapter,
  options: boolean | ValidateOptions = {},
): Promise<Finding[]> {
  const release = typeof options === 'boolean' ? options : options.release === true;
  const manuscriptId = typeof options === 'boolean' ? undefined : options.manuscript;
  const findings: Finding[] = [];
  for (const { id, path } of await manuscriptEntries(ws, manuscriptId)) {
    findings.push(...(await metadataFindings(ws, id, path, release)));
    findings.push(...(await checkManuscriptAssembly(ws, path)));
  }
  return findings;
}
