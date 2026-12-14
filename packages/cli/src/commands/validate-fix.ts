/**
 * Mechanical fixes for `validate --fix`.
 *
 * Only findings with a deterministic repair are touched: a block heading
 * anchor is rewritten to `sec-<short>`, a legacy include line is rewritten
 * to the canonical `blocks/_<short>.qmd` shortcode, and a heading whose
 * class list carries a legacy generic or unknown role class is
 * re-serialized through the manuscript heading helpers. Everything else is
 * left for the caller to report unchanged.
 */

import { joinHeading, splitHeading } from '@opendraft/manuscript';
import { SECTION_ROLES, parseBlockFileName, sectionAnchor } from '@opendraft/schema';
import type { WorkspaceAdapter } from '@opendraft/workspace';
import type { Finding } from '../output.js';
import { rewriteLegacyIncludes } from '../../../manuscript/src/include-rewrite.js';

/** Prefix of a `.deo-<role>` heading class. */
const ROLE_PREFIX = 'deo-';

/** Generic section type used by the manuscript heading helpers. */
const GENERIC_TYPE = 'section';

/** Repairs requested for one block file. */
interface BlockRepair {
  /** Rewrite the anchor to the block's canonical `sec-<short>`. */
  anchor: boolean;
  /** Drop unknown role classes and canonicalize the legacy generic class. */
  classes: boolean;
}

/**
 * Resolve the project-relative block path named by an assembly finding.
 *
 * Assembly findings carry the article path in `location` and the block
 * path (e.g. `blocks/_intro.qmd`) in `path`.
 *
 * @param finding - Finding produced by the validation stages.
 * @returns The block file path, or null when the finding has no block path.
 */
function blockPathOf(finding: Finding): string | null {
  if (finding.code !== 'OD308' && finding.code !== 'OD311') return null;
  if (!finding.path.startsWith('blocks/')) return null;
  const slash = finding.location.lastIndexOf('/');
  const dir = slash === -1 ? '' : finding.location.slice(0, slash);
  return dir === '' ? finding.path : `${dir}/${finding.path}`;
}

/**
 * Check whether a heading class is accepted by the assembly rules.
 *
 * Non-role classes are always accepted. A `.deo-<role>` class must name a
 * section role; the legacy `.deo-section` spelling is accepted here so the
 * heading re-serialization can canonicalize it to `.doco-section`.
 *
 * @param className - Class token without the leading dot.
 * @returns True when the class may stay on the heading.
 */
function isAllowedClass(className: string): boolean {
  if (!className.startsWith(ROLE_PREFIX)) return true;
  const role = className.slice(ROLE_PREFIX.length);
  return role === GENERIC_TYPE || SECTION_ROLES.includes(role);
}

/**
 * Derive the heading type from an ordered class list.
 *
 * @param classes - Class names without dots.
 * @returns `section` for the generic class, the role for `.deo-<role>`,
 *          or null when no class names a section type.
 */
function typeOfClasses(classes: readonly string[]): string | null {
  const roleClass = classes.find(
    (className) => className.startsWith(ROLE_PREFIX) || className === 'doco-section',
  );
  if (roleClass === undefined) return null;
  if (roleClass === 'doco-section' || roleClass === `${ROLE_PREFIX}${GENERIC_TYPE}`) {
    return GENERIC_TYPE;
  }
  return roleClass.slice(ROLE_PREFIX.length);
}

/**
 * Resolve a block file's canonical short name.
 *
 * @param path - Project-relative block file path.
 * @returns The short name, or null when the basename is not a block name.
 */
function shortOfBlock(path: string): string | null {
  const base = path.slice(path.lastIndexOf('/') + 1);
  return parseBlockFileName(base);
}

/**
 * Apply the requested repairs to one block file.
 *
 * A file whose first line is not a canonical heading is left unchanged;
 * assembly findings only point at files whose heading was parsed. The
 * result is written only when it differs from the source, so a second
 * `--fix` run performs no writes.
 *
 * @param ws - Workspace holding the block file.
 * @param path - Project-relative block file path.
 * @param repair - Which heading parts to rewrite.
 * @returns The path when the file changed, otherwise null.
 */
async function repairBlock(
  ws: WorkspaceAdapter,
  path: string,
  repair: BlockRepair,
): Promise<string | null> {
  const text = await ws.readFile(path);
  if (text === null) return null;
  const parts = splitHeading(text);
  if (parts.title === null || parts.anchor === null) return null;
  const short = shortOfBlock(path);
  const anchor = repair.anchor && short !== null ? sectionAnchor(short) : parts.anchor;
  const classes = repair.classes
    ? parts.classes.filter((className) => isAllowedClass(className))
    : parts.classes;
  const type = repair.classes ? typeOfClasses(classes) : (parts.type ?? null);
  const updated = joinHeading({ title: parts.title, anchor, type, classes }, parts.body);
  if (updated === text) return null;
  await ws.writeFile(path, updated);
  return path;
}

/**
 * Rewrite legacy include lines in one manuscript's assembly.
 *
 * @param ws - Workspace holding the manuscript.
 * @param articlePath - Project-relative `article.qmd` path.
 * @returns The path when the file changed, otherwise null.
 */
async function repairIncludes(
  ws: WorkspaceAdapter,
  articlePath: string,
): Promise<string | null> {
  const text = await ws.readFile(articlePath);
  if (text === null) return null;
  const updated = rewriteLegacyIncludes(text);
  if (updated === text) return null;
  await ws.writeFile(articlePath, updated);
  return articlePath;
}

/**
 * Apply every mechanically fixable finding.
 *
 * @param ws - Workspace to read and write.
 * @param findings - Findings from the preceding validation run.
 * @returns Project-relative paths of the files that were rewritten.
 */
export async function applyValidationFixes(
  ws: WorkspaceAdapter,
  findings: readonly Finding[],
): Promise<string[]> {
  const repairs = new Map<string, BlockRepair>();
  const articles = new Set<string>();
  for (const finding of findings) {
    if (finding.code === 'OD301') {
      if (finding.location.endsWith('/article.qmd')) articles.add(finding.location);
      continue;
    }
    const path = blockPathOf(finding);
    if (path === null) continue;
    const current = repairs.get(path) ?? { anchor: false, classes: false };
    if (finding.code === 'OD311') current.anchor = true;
    if (finding.code === 'OD308') current.classes = true;
    repairs.set(path, current);
  }

  const changed: string[] = [];
  for (const [path, repair] of repairs) {
    const result = await repairBlock(ws, path, repair);
    if (result !== null) changed.push(result);
  }
  for (const articlePath of articles) {
    const result = await repairIncludes(ws, articlePath);
    if (result !== null) changed.push(result);
  }
  return changed;
}
