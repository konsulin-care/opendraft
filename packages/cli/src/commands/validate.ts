import { validateProject } from '@opendraft/validate';
import { NodeFsWorkspace } from '@opendraft/workspace/node';
import { COMMAND_USAGE, parseArgs } from '../args.js';
import { printReport, type Finding } from '../output.js';
import { cliProtocolOptions } from '../protocol.js';
import { resolveManuscript } from '../resolve-manuscript.js';

/**
 * Run the `validate` command by delegating to validateProject.
 *
 * Arguments are parsed by the shared strict parser: an unknown flag
 * (`--releases`, say) prints the command usage and exits 2 instead of
 * validating leniently.
 *
 * @param args - Optional project root (defaults to cwd) plus the flags
 *               `--json`, `--offline`, `--release` and `-m`/`--manuscript`.
 * @returns Exit code: 0 when no errors (warnings allowed), 1 otherwise,
 *          2 on usage errors or an unknown manuscript id.
 */
export async function validateCommand(args: string[]): Promise<number> {
  const parsed = parseArgs(args, {
    flags: ['--json', '--offline', '--release'],
    values: { '-m': 'manuscript', '--manuscript': 'manuscript' },
  });
  if (parsed.errors.length > 0) {
    console.error(COMMAND_USAGE.validate);
    return 2;
  }
  const json = parsed.options['--json'] === true;
  const offline = parsed.options['--offline'] === true;
  const release = parsed.options['--release'] === true;
  const requested = parsed.options.manuscript;
  const root = parsed.positionals[0] ?? process.cwd();
  let manuscript: string | undefined;
  if (typeof requested === 'string') {
    const resolved = resolveManuscript(root, requested);
    if (!resolved.ok) {
      console.error(resolved.message);
      return 2;
    }
    manuscript = resolved.entry.id;
  }
  const found = await validateProject(new NodeFsWorkspace(root), {
    ...cliProtocolOptions({ offline }),
    offline,
    release,
    manuscript,
  });
  const findings: Finding[] = found.flatMap((finding) =>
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
  printReport(findings, json);
  return findings.some((finding) => finding.level === 'error') ? 1 : 0;
}
