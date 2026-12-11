// @vitest-environment node
import { describe, it, expect } from 'vitest';
import { loadConfigFromFile } from 'vite';
import { readFileSync } from 'node:fs';
import { resolve, dirname } from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

const CONFIG_PATH = resolve(__dirname, 'vite.config.ts');

/**
 * Load apps/web/vite.config.ts the way Vite does, for config assertions.
 * @param command - Vite command to configure against.
 * @returns The resolved config, or undefined when loading failed.
 */
async function loadWebConfig(command: 'build' | 'serve') {
  const mode = command === 'build' ? 'production' : 'development';
  const result = await loadConfigFromFile({ command, mode }, CONFIG_PATH);
  return result?.config;
}

/** Flatten a Vite config's plugin entries into their names. */
function pluginNames(config: Awaited<ReturnType<typeof loadWebConfig>>) {
  return (config?.plugins ?? [])
    .flat()
    .map((p) => (p as { name?: string }).name);
}

/**
 * Load the build config with ANALYZE set, restoring the prior value afterwards.
 * @param value - Value to assign to ANALYZE, or undefined to unset it.
 * @returns The flattened plugin names of the resolved build config.
 */
async function buildPluginNamesWithAnalyze(value: string | undefined) {
  const previous = process.env.ANALYZE;
  if (value === undefined) {
    delete process.env.ANALYZE;
  } else {
    process.env.ANALYZE = value;
  }
  try {
    const config = await loadWebConfig('build');
    return pluginNames(config);
  } finally {
    if (previous === undefined) {
      delete process.env.ANALYZE;
    } else {
      process.env.ANALYZE = previous;
    }
  }
}

describe('vite.config server', () => {
  it('should bind server to IPv4 localhost for Tailscale compatibility', async () => {
    const config = await loadWebConfig('serve');

    expect(config?.server?.host).toBe('127.0.0.1');
  });

  it('should include the Tailwind CSS plugin', async () => {
    const config = await loadWebConfig('serve');

    expect(pluginNames(config).some((name) => name?.includes('tailwind'))).toBe(
      true,
    );
  });

  it('should proxy /@api to the local BFF while binding 127.0.0.1', async () => {
    const config = await loadWebConfig('serve');

    expect(config?.server?.host).toBe('127.0.0.1');
    expect(config?.server?.proxy?.['/@api']).toMatchObject({
      target: 'http://127.0.0.1:8080',
      changeOrigin: false,
    });
  });

  it('should run tests in the jsdom environment with globals enabled', async () => {
    const config = await loadWebConfig('serve');

    const testOptions = (config as { test?: { environment?: string; globals?: boolean } })
      .test;
    expect(testOptions?.environment).toBe('jsdom');
    expect(testOptions?.globals).toBe(true);
  });

  it('should type the vitest block with vitest defineConfig', () => {
    const source = readFileSync(CONFIG_PATH, 'utf8');

    // A `test` block typed by vite's defineConfig fails tsc with TS2769,
    // because UserConfigExport has no `test` key.
    expect(source).toMatch(/import\s*\{\s*defineConfig\s*\}\s*from\s*['"]vitest\/config['"]/);
  });
});

/** One inline entry of the vitest `test.projects` array. */
interface InlineProject {
  test?: {
    name?: string;
    environment?: string;
    pool?: string;
    include?: string[];
    exclude?: string[];
  };
}

/** The node-environment suites that load vite.config.ts themselves. */
const CONFIG_SUITES = ['vite.config.test.ts', 'vite.pwa.test.ts', 'src/browser-externals.guard.test.ts'];

/**
 * Read the inline test projects of the resolved web config.
 * @returns The declared project entries, empty when the config declares none.
 */
async function loadProjects(): Promise<InlineProject[]> {
  const config = await loadWebConfig('serve');
  return (config as { test?: { projects?: InlineProject[] } }).test?.projects ?? [];
}

describe('vite.config test projects', () => {
  it('should expose exactly the web-config and web-app projects', async () => {
    const projects = await loadProjects();

    expect(projects.map((project) => project.test?.name)).toEqual(['web-config', 'web-app']);
  });

  it('should run the config-loading suites on forks in the node environment', async () => {
    const [configProject] = await loadProjects();

    expect(configProject?.test?.environment).toBe('node');
    expect(configProject?.test?.pool).toBe('forks');
    expect(configProject?.test?.include).toEqual(CONFIG_SUITES);
  });

  it('should run the app suites on vm threads in jsdom without the config suites', async () => {
    const config = await loadWebConfig('serve');
    const testOptions = (
      config as { test?: { environment?: string; pool?: string; projects?: InlineProject[] } }
    ).test;
    const appProject = testOptions?.projects?.[1]?.test;

    // web-app inherits the root options, so fall back to them when unset.
    expect(appProject?.environment ?? testOptions?.environment).toBe('jsdom');
    expect(appProject?.pool ?? testOptions?.pool).toBe('vmThreads');
    expect(appProject?.exclude).toEqual(expect.arrayContaining(CONFIG_SUITES));
  });
});

describe('vite.config build plugins', () => {
  it('should include the visualizer plugin when ANALYZE=1', async () => {
    const names = await buildPluginNamesWithAnalyze('1');

    expect(names).toContain('visualizer');
  });

  it('should omit the visualizer plugin without ANALYZE', async () => {
    const names = await buildPluginNamesWithAnalyze(undefined);

    expect(names).not.toContain('visualizer');
  });
});

describe('vite.config build output', () => {
  it('should build assets under the reserved @assets path', async () => {
    const config = await loadWebConfig('build');

    expect(config?.build?.assetsDir).toBe('@assets');
  });

  it('should enable the build manifest and wire the chunk helpers', async () => {
    const config = await loadWebConfig('build');

    expect(config?.build?.manifest).toBe(true);
    const output = config?.build?.rollupOptions?.output;
    const outputOptions = Array.isArray(output) ? output[0] : output;
    expect(typeof outputOptions?.manualChunks).toBe('function');
    expect(typeof outputOptions?.chunkFileNames).toBe('function');

    const manualChunks = outputOptions?.manualChunks as
      | ((id: string) => string | undefined)
      | undefined;
    const chunkFileNames = outputOptions?.chunkFileNames as
      | ((chunk: { moduleIds: string[] }) => string)
      | undefined;

    expect(manualChunks?.('/repo/node_modules/react/index.js')).toBe(
      'vendor-react',
    );
    expect(manualChunks?.('/repo/apps/web/src/main.tsx')).toBeUndefined();
    expect(
      chunkFileNames?.({
        moduleIds: ['/repo/node_modules/@codemirror/legacy-modes/mode/clike.js'],
      }),
    ).toBe('@assets/lang/[name]-[hash].js');
  });
});
