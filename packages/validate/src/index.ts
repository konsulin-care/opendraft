import type { WorkspaceAdapter } from '@opendraft/workspace';
import { validateProjectStage } from './project-stage.js';
import { manuscriptEntries, validateManuscriptStage } from './manuscript-stage.js';
import { validateRdfStage } from './rdf-stage.js';
import type { RdfStageOptions } from './rdf-stage.js';
import type { Finding } from './types.js';

export { validateRdfStage } from './rdf-stage.js';
export type { RdfStageOptions } from './rdf-stage.js';

export { checkManuscriptAssembly } from './manuscript-stage.js';
export type { Finding, ValidateOptions } from './types.js';

/**
 * Validate a project workspace.
 *
 * @param ws - Workspace to validate.
 * @param options - Validation options; `manuscript` scopes manuscript and RDF findings.
 * @returns All findings from the executed stages.
 */
export async function validateProject(
  ws: WorkspaceAdapter,
  options: RdfStageOptions = {},
): Promise<Finding[]> {
  const project = await validateProjectStage(ws);
  const manuscript = await validateManuscriptStage(ws, options);
  let rdf = await validateRdfStage(ws, manuscript, options);
  if (options.manuscript !== undefined) {
    const paths = new Set((await manuscriptEntries(ws, options.manuscript)).map((e) => e.path));
    rdf = rdf.filter((finding) =>
      [...paths].some(
        (path) => finding.location === path || finding.location.startsWith(`${path}/`),
      ),
    );
  }
  return [...project, ...manuscript, ...rdf];
}
