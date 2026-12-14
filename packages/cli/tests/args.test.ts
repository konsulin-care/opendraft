import { describe, expect, it } from 'vitest';
import { COMMAND_USAGE, commandUsage, parseArgs } from '../src/args.js';

describe('parseArgs — options', () => {
  it('separates positionals from boolean flags', () => {
    const parsed = parseArgs(['project', '--json', '--offline'], {
      flags: ['--json', '--offline'],
    });

    expect(parsed.positionals).toEqual(['project']);
    expect(parsed.options).toEqual({ '--json': true, '--offline': true });
    expect(parsed.errors).toEqual([]);
  });

  it('stores value flags under their canonical key', () => {
    const parsed = parseArgs(['-m', 'demo', 'project'], {
      values: { '-m': 'manuscript', '--manuscript': 'manuscript' },
    });

    expect(parsed.positionals).toEqual(['project']);
    expect(parsed.options).toEqual({ manuscript: 'demo' });
    expect(parsed.errors).toEqual([]);
  });

  it('accepts an inline --flag=value spelling', () => {
    const parsed = parseArgs(['--manuscript=demo'], {
      values: { '--manuscript': 'manuscript' },
    });

    expect(parsed.options).toEqual({ manuscript: 'demo' });
    expect(parsed.errors).toEqual([]);
  });
});

describe('parseArgs — errors', () => {
  it('reports an unknown flag instead of ignoring it', () => {
    const parsed = parseArgs(['--releases'], { flags: ['--release'] });

    expect(parsed.errors).toEqual(['unknown flag --releases']);
    expect(parsed.options).toEqual({});
  });

  it('reports a value flag that lacks its value', () => {
    const parsed = parseArgs(['--manuscript', '--json'], {
      flags: ['--json'],
      values: { '--manuscript': 'manuscript' },
    });

    expect(parsed.errors).toEqual(['--manuscript requires a value']);
  });

  it('treats arguments after -- as positionals', () => {
    const parsed = parseArgs(['--', '--json'], { flags: ['--json'] });

    expect(parsed.positionals).toEqual(['--json']);
    expect(parsed.options).toEqual({});
    expect(parsed.errors).toEqual([]);
  });
});

describe('commandUsage', () => {
  it('returns the per-command usage text', () => {
    expect(commandUsage('validate')).toBe(COMMAND_USAGE.validate);
    expect(commandUsage('validate')).toContain('usage: opendraft validate');
  });

  it('returns null for an unknown command', () => {
    expect(commandUsage('nope')).toBeNull();
  });
});
