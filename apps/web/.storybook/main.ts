import type { StorybookConfig } from '@storybook/react-vite';

/**
 * Storybook configuration for the OpenDraft web app.
 *
 * Stories live next to components as CSF3 `*.stories.tsx` files. The Vite
 * config registers `vite-plugin-pwa`; it is stripped here so the static
 * catalog never emits a service worker (`sw.js`) into `dist/@storybook`.
 */
const config: StorybookConfig = {
  stories: ['../src/**/*.stories.@(ts|tsx)'],
  addons: ['@storybook/addon-docs', '@storybook/addon-a11y'],
  framework: { name: '@storybook/react-vite', options: {} },
  // vite.config.ts registers vite-plugin-pwa; strip it so no sw.js lands in the catalog
  viteFinal: async (cfg) => ({
    ...cfg,
    // The 500 kB chunk policy only covers the app's own dist/@assets chunks
    // (enforced by scripts/bundle-budget.ts). Storybook emits its own vendor
    // blobs here — axe (addon-a11y), DocsRenderer and the preview iframe —
    // which we cannot split, so raise the warning limit for this build only.
    build: { ...cfg.build, chunkSizeWarningLimit: 1300 },
    plugins: (cfg.plugins ?? []).flat().filter((p) => {
      if (!p || typeof p !== 'object' || !('name' in p)) return true;
      return !String(p.name).startsWith('vite-plugin-pwa');
    }),
  }),
};

export default config;
