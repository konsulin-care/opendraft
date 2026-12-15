import { copyFile, mkdir, readdir, rm } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

/** Repository root, resolved from this script's location in `packages/cli/scripts`. */
const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..', '..');

/** Staging directory inside the package; gitignored and shipped via `files`. */
const DOCS_DIR = join(ROOT, 'packages', 'cli', 'docs');

/** Copies the ADR markdown files into the staged docs directory. */
async function copyAdrs(): Promise<void> {
  const source = join(ROOT, 'docs', 'ADR');
  const target = join(DOCS_DIR, 'ADR');
  await mkdir(target, { recursive: true });
  const entries = await readdir(source, { withFileTypes: true });
  for (const entry of entries) {
    if (!entry.isFile() || !entry.name.endsWith('.md')) continue;
    await copyFile(join(source, entry.name), join(target, entry.name));
  }
}

/** Copies the protocol Turtle artifacts into the staged docs directory. */
async function copyProtocol(): Promise<void> {
  const source = join(ROOT, 'protocol');
  const target = join(DOCS_DIR, 'protocol');
  await mkdir(target, { recursive: true });
  const entries = await readdir(source, { withFileTypes: true });
  for (const entry of entries) {
    if (!entry.isFile() || !entry.name.endsWith('.ttl')) continue;
    await copyFile(join(source, entry.name), join(target, entry.name));
  }
}

/**
 * Stage the protocol schema and ADR markdown inside the package.
 *
 * The source of truth stays at the repository root; this only builds the
 * gitignored `packages/cli/docs` directory that `files` publishes, so a
 * packed tarball always carries the docs matching its bundle. The stage is
 * cleared first so a removed ADR cannot linger in a later tarball.
 *
 * @returns Promise that resolves once the docs are staged.
 */
export async function copyDocs(): Promise<void> {
  await rm(DOCS_DIR, { recursive: true, force: true });
  await mkdir(DOCS_DIR, { recursive: true });
  await copyFile(join(ROOT, 'docs', 'SCHEMA.md'), join(DOCS_DIR, 'SCHEMA.md'));
  await copyAdrs();
  await copyProtocol();
}

await copyDocs();
