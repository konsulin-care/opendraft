import { describe, it, expect } from 'vitest';
import { readFileSync } from 'fs';
import { resolve } from 'path';

const CSS_PATH = resolve(__dirname, 'review.css');
const css = readFileSync(CSS_PATH, 'utf-8');

describe('review.css — suggesting mode', () => {
  it('has no rule targeting .reading-column under .od-suggesting', () => {
    // Any selector combining .od-suggesting with .reading-column.
    const combined = /\.od-suggesting[^{}]*\.reading-column/;
    expect(css).not.toMatch(combined);
  });

  it('still sets caret-color for .od-suggesting editors', () => {
    const rule = css.match(/\.od-suggesting[^{}]*\{[^}]*\}/s);
    expect(rule, '.od-suggesting rule must exist').not.toBeNull();
    expect(rule![0]).toMatch(/caret-color:\s*var\(--od-suggesting\)/);
  });
});

describe('review.css — read-only diff', () => {
  it('hides .milkdown-diff-controls under .od-diff-readonly', () => {
    const rule = css.match(
      /\.od-diff-readonly\s+\.milkdown-diff-controls[\s,][^{}]*\{[^}]*\}/s,
    );
    expect(rule, '.od-diff-readonly .milkdown-diff-controls rule must exist').not.toBeNull();
    expect(rule![0]).toMatch(/display:\s*none/);
  });
});

describe('review.css — suggesting deletion ghost', () => {
  it('strikes the ghost through and allows pointer interaction', () => {
    const rules = css.match(/\.od-suggest-ghost[^{}]*\{[^}]*\}/gs) ?? [];
    expect(rules.length, '.od-suggest-ghost rule must exist').toBeGreaterThan(0);
    const combined = rules.join('\n');
    expect(combined).toMatch(/text-decoration:\s*line-through/);
    expect(combined).not.toMatch(/pointer-events:\s*none/);
  });

  it('shares ghost and deletion styling in one rule', () => {
    const shared = css.match(
      /([^{}]*\.od-suggest-ghost[^{}]*\.od-suggest-del[^{}]*|[^{}]*\.od-suggest-del[^{}]*\.od-suggest-ghost[^{}]*)\{([^}]*)\}/s,
    );
    expect(shared, 'shared ghost/del rule must exist').not.toBeNull();
    const selector = shared![1];
    expect(selector).toMatch(/\.od-suggest-ghost/);
    expect(selector).toMatch(/\.od-suggest-del/);
    const body = shared![2];
    expect(body).toMatch(/text-decoration:\s*line-through/);
    expect(body).toMatch(/text-decoration-color:\s*var\(--od-suggest-del\)/);
    expect(body).toMatch(/background-color:\s*var\(--od-suggest-del-tint\)/);
    expect(body).toMatch(/color:\s*var\(--od-suggest-del\)/);
  });

  it('declares no opacity or help cursor on the ghost', () => {
    const ghostRules = css.match(/\.od-suggest-ghost[^{}]*\{[^}]*\}/gs) ?? [];
    expect(ghostRules.length).toBeGreaterThan(0);
    const body = ghostRules.join('\n');
    expect(body).not.toMatch(/opacity\s*:/);
    expect(body).not.toMatch(/cursor\s*:\s*help/);
  });
});
