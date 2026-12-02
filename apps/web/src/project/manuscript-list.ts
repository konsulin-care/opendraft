import type { ConfigState } from '@opendraft/manuscript';
import { discoverProject } from '@opendraft/manuscript';
import type { WorkspaceAdapter } from '@opendraft/workspace';
import { parse } from 'yaml';
import { OPENDRAFT_CONFIG_PATH } from './scaffold';

/** One row of the manuscript list shown in the project drawer. */
export interface ManuscriptListEntry {
  /** Manuscript id, i.e. its folder name under `manuscripts/`. */
  id: string;
  /** Display title: the registry name when known, otherwise the id. */
  title: string;
  /** Whether the manuscript has an entry in `opendraft.yml`. */
  registered: boolean;
  /** Whether its config entry carries a `concept-doi` (published). */
  published: boolean;
}

/** Result of {@link loadManuscriptList}. */
export interface ManuscriptList {
  /** Configuration state reported by `discoverProject`. */
  config: ConfigState;
  /** Listed entries first, then unregistered folders. */
  entries: ManuscriptListEntry[];
}

/**
 * Read the ids of published manuscripts from `opendraft.yml`.
 *
 * A manuscript counts as published when its config entry carries a non-empty
 * `concept-doi` string. Missing or unparseable configs yield no ids.
 *
 * @param ws - Workspace holding the project.
 * @returns Ids whose config entry is published.
 */
async function publishedIds(ws: WorkspaceAdapter): Promise<Set<string>> {
  const raw = await ws.readFile(OPENDRAFT_CONFIG_PATH);
  if (raw === null) return new Set();

  let config: unknown;
  try {
    config = parse(raw);
  } catch {
    return new Set();
  }

  if (typeof config !== 'object' || config === null) return new Set();
  const manuscripts = (config as { manuscripts?: unknown }).manuscripts;
  if (!Array.isArray(manuscripts)) return new Set();

  const ids = new Set<string>();
  for (const entry of manuscripts) {
    if (typeof entry !== 'object' || entry === null) continue;
    const { id, ['concept-doi']: conceptDoi } = entry as {
      id?: unknown;
      ['concept-doi']?: unknown;
    };
    if (typeof id !== 'string') continue;
    if (typeof conceptDoi === 'string' && conceptDoi.length > 0) ids.add(id);
  }
  return ids;
}

/**
 * Load the manuscript list for the project drawer.
 *
 * Uses `discoverProject` for the config state, the listed ids and the
 * registrable folders absent from the config. Listed manuscripts come first
 * in `opendraft.yml` order and are registered; unlisted ids follow with
 * `registered` and `published` false. Titles come from the optional
 * display-name map and fall back to the id.
 *
 * @param ws - Workspace holding the project.
 * @param names - Optional registry display names keyed by manuscript id.
 * @returns The config state and the ordered entries.
 */
export async function loadManuscriptList(
  ws: WorkspaceAdapter,
  names: Record<string, string> = {},
): Promise<ManuscriptList> {
  const discovery = await discoverProject(ws);
  const published = await publishedIds(ws);

  const listed: ManuscriptListEntry[] = discovery.listed.map((id) => ({
    id,
    title: names[id] ?? id,
    registered: true,
    published: published.has(id),
  }));

  const unlisted: ManuscriptListEntry[] = discovery.unlisted.map((id) => ({
    id,
    title: names[id] ?? id,
    registered: false,
    published: false,
  }));

  return { config: discovery.config, entries: [...listed, ...unlisted] };
}
