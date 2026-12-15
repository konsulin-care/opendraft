import {
  applyPlan,
  discoverProject,
  normalizeManuscriptId,
  OPENDRAFT_CONFIG_PATH,
  planInit,
} from '@opendraft/manuscript';
import type {
  InitDecisions,
  InitPlan,
  ProjectDiscovery,
  ProtocolBlock,
} from '@opendraft/manuscript';
import { NodeFsWorkspace } from '@opendraft/workspace/node';
import { BUNDLED_PROTOCOL_LATEST } from '../protocol.js';
import { DEFAULT_INIT_IO, reportPlan, reportRejections } from './init-io.js';
import type { InitIo } from './init-io.js';

/** Usage line printed for flag errors. */
const INIT_USAGE =
  'usage: opendraft init [dir] [--manuscript <id>] [--yes] [--dry-run] [--check]';

/** Canonical protocol repository recorded in scaffolded configs. */
const PROTOCOL_REPOSITORY = 'https://github.com/konsulin-care/opendraft';

/** Protocol block for scaffolded projects: the embedded revision. */
const PROTOCOL: ProtocolBlock = {
  name: 'opendraft',
  version: BUNDLED_PROTOCOL_LATEST,
  repository: PROTOCOL_REPOSITORY,
  commit: BUNDLED_PROTOCOL_LATEST,
};

/** Parsed `init` arguments. */
interface InitArgs {
  /** Project root directory (first positional), or null when absent. */
  dir: string | null;
  /** Optional manuscript id from `--manuscript`. */
  manuscriptId: string | null;
  /** True when unlisted manuscripts are registered without a prompt. */
  yes: boolean;
  /** True when the plan is printed but nothing is written. */
  dryRun: boolean;
  /** True when the plan is printed and a non-empty plan is a failure. */
  check: boolean;
  /** True when an unknown flag was seen or `--manuscript` lacks a value. */
  invalid: boolean;
}

/**
 * Parse `init` arguments: one optional positional directory,
 * `--manuscript <id>`, `--yes`, `--dry-run`, and `--check`.
 *
 * @param args - Arguments after the command name.
 * @returns Parsed directory, optional manuscript id, flags, and invalid-flag marker.
 */
function parseArgs(args: string[]): InitArgs {
  let dir: string | null = null;
  let manuscriptId: string | null = null;
  let yes = false;
  let dryRun = false;
  let check = false;
  let invalid = false;
  for (let i = 0; i < args.length; i += 1) {
    const arg = args[i];
    if (arg === '--manuscript') {
      const value = args[i + 1];
      if (value === undefined || value.startsWith('--')) {
        return { dir, manuscriptId: null, yes, dryRun, check, invalid: true };
      }
      manuscriptId = value;
      i += 1;
      continue;
    }
    if (arg === '--yes') {
      yes = true;
      continue;
    }
    if (arg === '--dry-run') {
      dryRun = true;
      continue;
    }
    if (arg === '--check') {
      check = true;
      continue;
    }
    if (arg.startsWith('--')) {
      invalid = true;
      continue;
    }
    if (dir === null) dir = arg;
  }
  return { dir, manuscriptId, yes, dryRun, check, invalid };
}

/**
 * Report invalid configuration errors and decide nothing else.
 *
 * @param discovery - Discovery result whose config state is invalid.
 */
function reportConfigErrors(discovery: ProjectDiscovery): void {
  console.error(`Invalid ${OPENDRAFT_CONFIG_PATH}:`);
  for (const error of discovery.configErrors) console.error(`  ${error}`);
}

/**
 * Ask for confirmation before registering unlisted manuscripts. A dry run or
 * check previews the ids without writing, so it needs no confirmation.
 *
 * @param io - Interaction surface for prompts.
 * @param unlisted - Registrable candidate ids absent from the configuration.
 * @param yes - True when `--yes` was supplied.
 * @param dryRun - True when only a preview will be printed.
 * @returns The ids to register, or null when non-interactive input needs `--yes`.
 */
async function confirmUnlisted(
  io: InitIo,
  unlisted: string[],
  yes: boolean,
  dryRun: boolean,
): Promise<string[] | null> {
  if (yes) return unlisted;
  if (io.interactive) {
    const answer = await io.ask(
      `Add ${unlisted.length} unlisted manuscript(s) (${unlisted.join(', ')}) to opendraft.yml? [y/N] `,
    );
    return /^y(es)?$/i.test(answer.trim()) ? unlisted : [];
  }
  if (dryRun) return unlisted;
  for (const id of unlisted) console.log(id);
  console.error('Unlisted manuscripts found. Re-run with --yes to register them.');
  return null;
}

/**
 * Choose the manuscript id for a brand new project.
 *
 * @param io - Interaction surface for prompts.
 * @param manuscriptId - Id supplied through `--manuscript`, if any.
 * @returns The id to scaffold, or null when non-interactive input lacks one.
 */
async function chooseNewManuscriptId(
  io: InitIo,
  manuscriptId: string | null,
): Promise<string | null> {
  if (manuscriptId !== null) return manuscriptId;
  if (!io.interactive) return null;
  const answer = await io.ask('No manuscripts found. Project name: ');
  return normalizeManuscriptId(answer);
}

/**
 * Decide what init should do after discovery.
 *
 * @param io - Interaction surface for prompts.
 * @param discovery - Read-only discovery result for the project.
 * @param manuscriptId - Id supplied through `--manuscript`, if any.
 * @param flags - Parsed `--yes`, `--dry-run`, and `--check` flags.
 * @returns Decisions to plan, or an immediate exit code.
 */
async function resolveDecisions(
  io: InitIo,
  discovery: ProjectDiscovery,
  manuscriptId: string | null,
  flags: { yes: boolean; dryRun: boolean; check: boolean },
): Promise<{ decisions: InitDecisions } | { exit: number }> {
  if (discovery.config === 'valid') {
    if (discovery.unlisted.length === 0) {
      console.log('nothing to do');
      return { exit: 0 };
    }
    const confirmed = await confirmUnlisted(
      io,
      discovery.unlisted,
      flags.yes,
      flags.dryRun || flags.check,
    );
    if (confirmed === null) return { exit: 2 };
    if (confirmed.length === 0) {
      console.log('nothing to do');
      return { exit: 0 };
    }
    return { decisions: { addUnlisted: confirmed } };
  }

  const registrable = discovery.candidates
    .filter((candidate) => candidate.status === 'valid' || candidate.status === 'repairable')
    .map((candidate) => candidate.id);
  if (registrable.length > 0) return { decisions: { register: registrable } };

  const id = await chooseNewManuscriptId(io, manuscriptId);
  if (id === null) {
    console.error(
      'No existing manuscripts found. Provide --manuscript <id> to scaffold a new one.',
    );
    return { exit: 2 };
  }
  return { decisions: { newManuscriptId: id } };
}

/**
 * Print one line per planned file operation.
 *
 * @param plan - Plan whose files are reported.
 */
function printPlanFiles(plan: InitPlan): void {
  for (const file of plan.files) {
    console.log(`${file.op} ${file.path} (${file.reason})`);
  }
}

/**
 * Plan the decisions, then preview, gate, or apply the plan.
 *
 * @param ws - Workspace rooted at the project directory.
 * @param discovery - Read-only discovery result for the project.
 * @param decisions - Decisions to plan.
 * @param flags - Parsed `--dry-run` and `--check` flags.
 * @returns Exit code: 1 for a non-empty check plan or a write failure, else 0.
 */
async function executePlan(
  ws: NodeFsWorkspace,
  discovery: ProjectDiscovery,
  decisions: InitDecisions,
  flags: { dryRun: boolean; check: boolean },
): Promise<number> {
  try {
    const plan = await planInit(ws, discovery, decisions, { protocol: PROTOCOL });
    reportPlan(plan, !flags.dryRun);
    if (flags.check) {
      printPlanFiles(plan);
      return plan.files.length === 0 ? 0 : 1;
    }
    if (flags.dryRun) {
      printPlanFiles(plan);
      return 0;
    }
    await applyPlan(ws, plan);
  } catch (err: unknown) {
    console.error(err instanceof Error ? err.message : String(err));
    return 1;
  }
  return 0;
}

/**
 * Run `opendraft init` on top of discovery, plan, and apply.
 *
 * An invalid configuration is reported and exits 1. A valid configuration
 * with no unlisted registrable folders reports `nothing to do` and exits 0.
 * Otherwise all registrable candidates are registered, scaffolding a new
 * manuscript only when none exists. Non-interactive runs without a candidate
 * or an id exit 2. `--yes` registers unlisted manuscripts without prompting.
 * `--dry-run` prints the planned operations and writes nothing. `--check`
 * prints the plan and exits 1 when it is non-empty, without writing anything;
 * it conflicts with `--dry-run`.
 *
 * @param args - Arguments after the command name: optional project
 *               directory, optional `--manuscript <id>`, `--yes`,
 *               `--dry-run`, and `--check`.
 * @param io - Injectable interaction surface; non-interactive by default.
 * @returns Exit code: 0 on success or nothing to do, 1 for invalid config,
 *          invalid id, write failure, or a non-empty `--check` plan, 2 on usage errors.
 */
export async function initCommand(
  args: string[],
  io: InitIo = DEFAULT_INIT_IO,
): Promise<number> {
  const { dir, manuscriptId, yes, dryRun, check, invalid } = parseArgs(args);
  if (invalid || (check && dryRun)) {
    console.error(INIT_USAGE);
    return 2;
  }

  const ws = new NodeFsWorkspace(dir ?? process.cwd());

  let discovery: ProjectDiscovery;
  try {
    discovery = await discoverProject(ws);
  } catch (err: unknown) {
    console.error(err instanceof Error ? err.message : String(err));
    return 1;
  }

  if (discovery.config === 'invalid') {
    reportConfigErrors(discovery);
    return 1;
  }

  reportRejections(discovery);

  const decisions = await resolveDecisions(io, discovery, manuscriptId, {
    yes,
    dryRun,
    check,
  });
  if ('exit' in decisions) return decisions.exit;

  return executePlan(ws, discovery, decisions.decisions, { dryRun, check });
}
