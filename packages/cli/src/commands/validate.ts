import { validateProject } from '@opendraft/validate';
import { NodeFsWorkspace } from '@opendraft/workspace/node';
import { COMMAND_USAGE, parseArgs, type ArgSpec } from '../args.js';
import { printReport, type Finding } from '../output.js';
import { applyPolicy, isKnownCode, readPolicy, splitIgnoreArgs } from '../policy.js';
import { cliProtocolOptions } from '../protocol.js';
import { resolveManuscript } from '../resolve-manuscript.js';
import { applyValidationFixes } from './validate-fix.js';

/** Flags accepted by the `validate` command. */
const VALIDATE_ARG_SPEC: ArgSpec = {
  flags: ['--json', '--offline', '--release', '--fix'],
  values: { '-m': 'manuscript', '--manuscript': 'manuscript' },
};

/** Result of resolving the optional `-m`/`--manuscript` request. */
type ManuscriptSelection = { ok: true; manuscript?: string } | { ok: false };

/**
 * Resolve the requested manuscript id, printing the registered ids on error.
 *
 * @param root - Project root directory.
 * @param requested - Raw value of the manuscript flag, if any.
 * @returns The resolved id (or undefined when unrequested), or a failure marker.
 */
function selectManuscript(root: string, requested: unknown): ManuscriptSelection {
  if (typeof requested !== 'string') return { ok: true };
  const resolved = resolveManuscript(root, requested);
  if (!resolved.ok) {
    console.error(resolved.message);
    return { ok: false };
  }
  return { ok: true, manuscript: resolved.entry.id };
}

/**
 * Map validator findings to CLI findings, dropping informational entries.
 *
 * @param found - Findings returned by the validation stages.
 * @returns Findings carrying only the stable fields of the CLI report.
 */
function toFindings(found: Awaited<ReturnType<typeof validateProject>>): Finding[] {
  return found.flatMap((finding) =>
    finding.level === 'info'
      ? []
      : [
          {
            level: finding.level,
            code: finding.code,
            location: finding.location,
            path: finding.path,
            message: finding.message,
          },
        ],
  );
}

/**
 * Run the `validate` command by delegating to validateProject.
 *
 * Arguments are parsed by the shared strict parser: an unknown flag
 * (`--releases`, say) prints the command usage and exits 2 instead of
 * validating leniently.
 *
 * @param args - Optional project root (defaults to cwd) plus the flags
 *               `--json`, `--offline`, `--release`, `--fix`, repeatable
 *               `--ignore` and `-m`/`--manuscript`.
 * @returns Exit code: 0 when no errors remain after policy (warnings allowed),
 *          1 otherwise, 2 on usage errors or an unknown manuscript id.
 */
export async function validateCommand(args: string[]): Promise<number> {
  const ignores = splitIgnoreArgs(args);
  if (ignores.errors.length > 0) {
    console.error(COMMAND_USAGE.validate);
    return 2;
  }
  const unknownCodes = ignores.codes.filter((code) => !isKnownCode(code));
  if (unknownCodes.length > 0) {
    console.error(`Unknown validation code: ${unknownCodes.join(', ')}`);
    console.error(COMMAND_USAGE.validate);
    return 2;
  }
  const parsed = parseArgs(ignores.remaining, VALIDATE_ARG_SPEC);
  if (parsed.errors.length > 0) {
    console.error(COMMAND_USAGE.validate);
    return 2;
  }
  const root = parsed.positionals[0] ?? process.cwd();
  const selected = selectManuscript(root, parsed.options.manuscript);
  if (!selected.ok) return 2;
  const ws = new NodeFsWorkspace(root);
  const options = {
    ...cliProtocolOptions({ offline: parsed.options['--offline'] === true }),
    offline: parsed.options['--offline'] === true,
    release: parsed.options['--release'] === true,
    manuscript: selected.manuscript,
  };
  let found = await validateProject(ws, options);
  if (parsed.options['--fix'] === true) {
    const changed = await applyValidationFixes(ws, toFindings(found));
    if (changed.length > 0) found = await validateProject(ws, options);
  }
  const policy = readPolicy(root);
  const applied = applyPolicy(toFindings(found), {
    ignore: new Set([...policy.ignore, ...ignores.codes]),
    maxWarnings: policy.maxWarnings,
  });
  printReport(applied, parsed.options['--json'] === true);
  return applied.some((finding) => finding.level === 'error') ? 1 : 0;
}
