import ignore from 'ignore';
import type { Ignore } from 'ignore';

interface Layer {
  dir: string;
  ig: Ignore;
}

function rel(dir: string, p: string): string {
  return dir === '' ? p : p.slice(dir.length + 1);
}

/** Apply layers in order; deeper rules win. Returns final ignored state. */
function evaluate(layers: Layer[], path: string, isDir: boolean): boolean {
  let ignored = false;
  for (const { dir, ig } of layers) {
    if (dir !== '' && !path.startsWith(`${dir}/`)) continue;
    const r = rel(dir, path) + (isDir ? '/' : '');
    const res = ig.test(r);
    if (res.ignored) ignored = true;
    else if (res.unignored) ignored = false;
  }
  return ignored;
}

/**
 * Decide whether a repo-relative path is ignored using git semantics.
 * @param read - Returns content of a repo-relative .gitignore, or null.
 * @param filepath - Repo-relative file path (no leading './' or '/').
 * @returns True when the file or any ancestor directory is ignored.
 */
export async function isIgnoredPath(
  read: (path: string) => Promise<string | null>,
  filepath: string,
): Promise<boolean> {
  const clean = filepath.replace(/^\.?\//, '');
  const parts = clean.split('/');
  const layers: Layer[] = [];
  for (let i = 0; i < parts.length; i++) {
    const dir = parts.slice(0, i).join('/');
    const text = await read(dir === '' ? '.gitignore' : `${dir}/.gitignore`);
    if (text !== null) layers.push({ dir, ig: ignore().add(text) });
    // Check the directory itself (parts[0..i]) once its parents' rules are loaded.
    if (i < parts.length - 1) {
      const sub = parts.slice(0, i + 1).join('/');
      if (evaluate(layers, sub, true)) return true;
    }
  }
  return evaluate(layers, clean, false);
}
