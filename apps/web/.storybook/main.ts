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
    plugins: (cfg.plugins ?? []).flat().filter((p) => {
      if (!p || typeof p !== 'object' || !('name' in p)) return true;
      return !String(p.name).startsWith('vite-plugin-pwa');
    }),
  }),
};

export default config;
