import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { getCodeDefinition } from '@opendraft/schema';
import { parse } from 'yaml';
import type { Finding } from './output.js';

/** Validation policy read from opendraft.yml. */
export interface ValidationPolicy {
  /** Stable finding codes the project allowlists. */
  ignore: ReadonlySet<string>;
  /** Maximum number of warnings allowed before the run fails, when set. */
  maxWarnings?: number;
}

/** Result of extracting repeatable `--ignore` flags from the argument list. */
export interface IgnoreArgs {
  /** Arguments left for the shared parser. */
  remaining: string[];
  /** Requested code allowlist, in argument order. */
  codes: string[];
  /** Usage errors for `--ignore` missing its value. */
  errors: string[];
}

/**
 * Extract every repeatable `--ignore <code>` (and `--ignore=<code>`) flag.
 *
 * The flags are removed from the returned arguments so the shared strict
 * parser still rejects every other unknown flag. Option parsing ends at a
 * bare `--`, mirroring {@link parseArgs}.
 *
 * @param args - Arguments after the command name.
 * @returns Remaining arguments, collected codes and usage errors.
 */
export function splitIgnoreArgs(args: readonly string[]): IgnoreArgs {
  const remaining: string[] = [];
  const codes: string[] = [];
  const errors: string[] = [];
  let optionsEnded = false;
  for (let i = 0; i < args.length; i += 1) {
    const arg = args[i];
    if (optionsEnded) {
      remaining.push(arg);
      continue;
    }
    if (arg === '--') {
      optionsEnded = true;
      remaining.push(arg);
      continue;
    }
    if (arg === '--ignore') {
      const value = args[i + 1];
      if (value === undefined || (value.startsWith('-') && value !== '-')) {
        errors.push('--ignore requires a value');
        continue;
      }
      codes.push(value);
      i += 1;
      continue;
    }
    if (arg.startsWith('--ignore=')) {
      const value = arg.slice('--ignore='.length);
      if (value === '') {
        errors.push('--ignore requires a value');
        continue;
      }
      codes.push(value);
      continue;
    }
    remaining.push(arg);
  }
  return { remaining, codes, errors };
}

/**
 * Check whether a string names a declared validation code.
 *
 * @param code - Candidate code such as `OD301`.
 * @returns True when the code is declared in the registry.
 */
export function isKnownCode(code: string): boolean {
  return getCodeDefinition(code) !== undefined;
}

/**
 * Read the `policy` block from a project's opendraft.yml.
 *
 * A missing, unparseable or malformed policy block yields an empty policy;
 * schema validation reports the underlying configuration error separately.
 *
 * @param root - Project root directory containing opendraft.yml.
 * @returns Ignore set plus the optional warning budget.
 */
export function readPolicy(root: string): ValidationPolicy {
  let config: unknown;
  try {
    config = parse(readFileSync(join(root, 'opendraft.yml'), 'utf8'));
  } catch {
    return { ignore: new Set() };
  }
  const raw = (config as { policy?: unknown } | null)?.policy;
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) {
    return { ignore: new Set() };
  }
  const { ignore, maxWarnings } = raw as { ignore?: unknown; maxWarnings?: unknown };
  const codes = Array.isArray(ignore)
    ? ignore.filter((code): code is string => typeof code === 'string')
    : [];
  const budget =
    typeof maxWarnings === 'number' && Number.isInteger(maxWarnings) && maxWarnings >= 0
      ? maxWarnings
      : undefined;
  const ignoreCodes = new Set(codes);
  return budget === undefined ? { ignore: ignoreCodes } : { ignore: ignoreCodes, maxWarnings: budget };
}

/**
 * Apply an allowlist and warning budget to a run's findings.
 *
 * Ignored codes are removed first, so they neither fail the run nor count
 * towards the warning budget. When the remaining warning count exceeds
 * `maxWarnings`, exactly one policy error is appended.
 *
 * @param findings - Findings produced by the validation stages.
 * @param policy - Allowlisted codes plus the optional warning budget.
 * @returns Filtered findings, with a single policy error when the budget is exceeded.
 */
export function applyPolicy(findings: readonly Finding[], policy: ValidationPolicy): Finding[] {
  const kept = findings.filter(
    (finding) => finding.code === undefined || !policy.ignore.has(finding.code),
  );
  if (policy.maxWarnings === undefined) return kept;
  const warnings = kept.filter((finding) => finding.level === 'warning').length;
  if (warnings <= policy.maxWarnings) return kept;
  return [
    ...kept,
    {
      level: 'error',
      location: 'policy',
      path: 'policy.maxWarnings',
      message: `warning count ${warnings} exceeds policy.maxWarnings ${policy.maxWarnings}`,
    },
  ];
}
