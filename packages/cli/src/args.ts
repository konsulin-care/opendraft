/**
 * Shared argument parser for the OpenDraft CLI.
 *
 * Commands declare the flags they accept and receive the parsed
 * positionals, flags and any usage errors. Unknown flags are errors
 * instead of being silently ignored, so a typo cannot make a command
 * validate or write something unintended.
 */

/** Flags accepted by {@link parseArgs}. */
export interface ArgSpec {
  /** Boolean flag spellings accepted without a value (for example `--json`). */
  flags?: readonly string[];
  /** Value flag spellings mapped to the canonical key used in the result. */
  values?: Readonly<Record<string, string>>;
}

/** Result of parsing CLI arguments. */
export interface ParsedArgs {
  /** Non-flag arguments, in order. */
  positionals: string[];
  /** Parsed options: `true` for booleans, the value string for value flags. */
  options: Record<string, string | true>;
  /** Unknown flags and value flags missing their value, in argument order. */
  errors: string[];
}

/**
 * Parse CLI arguments against an explicit flag specification.
 *
 * Bare `--` ends option parsing: every later argument is positional.
 * A `--flag=value` spelling is accepted for declared value flags.
 * Anything beginning with `-` that is not declared is reported in
 * `errors` rather than treated as a positional.
 *
 * @param args - Arguments after the command name.
 * @param spec - Declared boolean and value flags.
 * @returns Parsed positionals, options and usage errors.
 */
export function parseArgs(args: readonly string[], spec: ArgSpec = {}): ParsedArgs {
  const flags = new Set(spec.flags ?? []);
  const values = spec.values ?? {};
  const positionals: string[] = [];
  const options: Record<string, string | true> = {};
  const errors: string[] = [];
  let optionsEnded = false;
  for (let i = 0; i < args.length; i += 1) {
    const arg = args[i];
    if (optionsEnded) {
      positionals.push(arg);
      continue;
    }
    if (arg === '--') {
      optionsEnded = true;
      continue;
    }
    if (flags.has(arg)) {
      options[arg] = true;
      continue;
    }
    const [name, inline] = splitValue(arg);
    const key = values[name];
    if (key !== undefined) {
      if (inline !== null) {
        options[key] = inline;
        continue;
      }
      const value = args[i + 1];
      if (value === undefined || (value.startsWith('-') && value !== '-')) {
        errors.push(`${name} requires a value`);
        continue;
      }
      options[key] = value;
      i += 1;
      continue;
    }
    if (arg.startsWith('-') && arg !== '-') {
      errors.push(`unknown flag ${name}`);
      continue;
    }
    positionals.push(arg);
  }
  return { positionals, options, errors };
}

/**
 * Split a `--flag=value` argument into its name and inline value.
 *
 * @param arg - Raw argument to inspect.
 * @returns The flag name plus inline value, or the raw argument and `null`.
 */
function splitValue(arg: string): [string, string | null] {
  if (!arg.startsWith('--')) return [arg, null];
  const index = arg.indexOf('=');
  if (index === -1) return [arg, null];
  return [arg.slice(0, index), arg.slice(index + 1)];
}

/** Per-command usage text printed by `<command> --help` and usage errors. */
export const COMMAND_USAGE = {
  validate: 'usage: opendraft validate [dir] [--json] [--offline] [--release]',
  init: 'usage: opendraft init [dir] [--manuscript <id>] [--yes] [--dry-run]',
  manuscript: 'usage: opendraft manuscript add <id> [dir]',
  block: [
    'usage: opendraft block add <title> [dir] [-m <id>] [--after <short>] [--type <type>]',
    '       opendraft block ls [dir] [-m <id>]',
    '       opendraft block normalize [dir] [-m <id>]',
  ].join('\n'),
  protocol: 'usage: opendraft protocol upgrade [dir]',
  rdf: 'usage: opendraft rdf [dir] [-m <id>]',
} as const;

/**
 * Look up the usage text for a top-level command.
 *
 * @param command - Command name from the first CLI argument.
 * @returns That command's usage text, or null when the command is unknown.
 */
export function commandUsage(command: string): string | null {
  if (Object.hasOwn(COMMAND_USAGE, command)) {
    return COMMAND_USAGE[command as keyof typeof COMMAND_USAGE];
  }
  return null;
}
