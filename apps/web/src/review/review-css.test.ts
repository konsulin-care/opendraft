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
    const rule = css.match(/\.od-suggest-ghost\s*\{[^}]*\}/s);
    expect(rule, '.od-suggest-ghost rule must exist').not.toBeNull();
    expect(rule![0]).toMatch(/text-decoration:\s*line-through/);
    expect(rule![0]).not.toMatch(/pointer-events:\s*none/);
  });
});
