// @vitest-environment node
import { describe, it, expect } from 'vitest';
import { vendorChunk, chunkFileName } from './vite.chunks';

const nm = '/repo/node_modules';

describe('vendorChunk', () => {
  it('maps react, react-dom and scheduler to vendor-react', () => {
    expect(vendorChunk(`${nm}/react/index.js`)).toBe('vendor-react');
    expect(vendorChunk(`${nm}/react-dom/client.js`)).toBe('vendor-react');
    expect(vendorChunk(`${nm}/scheduler/cjs/scheduler.js`)).toBe('vendor-react');
  });

  it('maps katex to vendor-katex', () => {
    expect(vendorChunk(`${nm}/katex/dist/katex.js`)).toBe('vendor-katex');
  });

  it('returns undefined for language modes, language data, other lang packages and app source', () => {
    expect(vendorChunk(`${nm}/@codemirror/legacy-modes/mode/clike.js`)).toBeUndefined();
    expect(vendorChunk(`${nm}/@codemirror/language-data/dist/index.js`)).toBeUndefined();
    expect(vendorChunk(`${nm}/@codemirror/lang-rust/dist/index.js`)).toBeUndefined();
    expect(vendorChunk('/repo/apps/web/src/main.tsx')).toBeUndefined();
  });

  it('resolves pnpm nested node_modules layouts', () => {
    expect(
      vendorChunk(
        '/repo/node_modules/.pnpm/@codemirror+state@6.7.6/node_modules/@codemirror/state/dist/index.js',
      ),
    ).toBe('vendor-codemirror-core');
  });

  it('gives the Vite preload helper its own chunk', () => {
    expect(vendorChunk('\0vite/preload-helper.js')).toBe('vite-preload');
  });

  it('leaves application source ids outside node_modules unchunked', () => {
    expect(vendorChunk('/repo/apps/web/src/main.tsx')).toBeUndefined();
    expect(vendorChunk('apps/web/src/components/EditorArea.tsx')).toBeUndefined();
  });
});

describe('vendorChunk editor stacks', () => {
  const cases: Array<[string, string, string]> = [
    ['milkdown kit', `${nm}/@milkdown/kit/index.js`, 'vendor-milkdown'],
    ['milkdown plugin', `${nm}/@milkdown/plugin-slash/lib/index.js`, 'vendor-milkdown'],
    ['milkdown react binding', `${nm}/@milkdown/react/lib/index.js`, 'vendor-milkdown'],
    ['milkdown crepe', `${nm}/@milkdown/crepe/lib/esm/index.js`, 'vendor-milkdown-crepe'],
    ['prosemirror package', `${nm}/prosemirror-model/dist/index.js`, 'vendor-prosemirror'],
    ['prosemirror adapter', `${nm}/@prosemirror-adapter/react/index.js`, 'vendor-prosemirror'],
    ['lezer common', `${nm}/@lezer/common/dist/index.js`, 'vendor-lezer'],
    ['lezer highlight', `${nm}/@lezer/highlight/dist/index.js`, 'vendor-lezer'],
    ['crelt', `${nm}/crelt/index.js`, 'vendor-editor-shared'],
    ['w3c-keyname', `${nm}/w3c-keyname/index.js`, 'vendor-editor-shared'],
    ['style-mod', `${nm}/style-mod/src/style-mod.js`, 'vendor-editor-shared'],
    ['codemirror state', `${nm}/@codemirror/state/dist/index.js`, 'vendor-codemirror-core'],
    ['codemirror view', `${nm}/@codemirror/view/dist/index.js`, 'vendor-codemirror-core'],
    ['codemirror language', `${nm}/@codemirror/language/dist/index.js`, 'vendor-codemirror'],
    ['codemirror lang-markdown', `${nm}/@codemirror/lang-markdown/dist/index.js`, 'vendor-codemirror'],
  ];

  it.each(cases)('maps %s to its vendor chunk', (_name, id, chunk) => {
    expect(vendorChunk(id)).toBe(chunk);
  });
});

describe('vendorChunk markdown stack', () => {
  const packages = [
    'remark-parse',
    'remark-math',
    'remark-stringify',
    'remark-gfm',
    'remark-inline-links',
    'unified',
    'micromark',
    'micromark-util-character',
    'micromark-extension-math',
    'mdast-util-from-markdown',
    'mdast-util-math',
    'unist-util-visit',
    'vfile',
    'vfile-message',
  ];

  it('maps remark, unified, micromark, mdast-util, unist-util and vfile to vendor-markdown', () => {
    for (const pkg of packages) {
      expect(vendorChunk(`${nm}/${pkg}/index.js`)).toBe('vendor-markdown');
    }
  });

  it('maps the small markdown helpers to vendor-markdown while milkdown keeps its chunk', () => {
    const helpers = [
      'bail',
      'trough',
      'devlop',
      'ccount',
      'is-plain-obj',
      'longest-streak',
      'markdown-table',
      'zwitch',
      'escape-string-regexp',
      'character-entities',
      'decode-named-character-reference',
    ];
    for (const pkg of helpers) {
      expect(vendorChunk(`${nm}/${pkg}/index.js`)).toBe('vendor-markdown');
    }
    expect(vendorChunk(`${nm}/@milkdown/kit/index.js`)).toBe('vendor-milkdown');
  });
});

describe('vendorChunk floating-ui', () => {
  it('maps @floating-ui packages to vendor-floating-ui', () => {
    expect(vendorChunk(`${nm}/@floating-ui/dom/dist/floating-ui.dom.mjs`)).toBe(
      'vendor-floating-ui',
    );
    expect(vendorChunk(`${nm}/@floating-ui/core/dist/floating-ui.core.mjs`)).toBe(
      'vendor-floating-ui',
    );
    expect(vendorChunk(`${nm}/@floating-ui/utils/dist/floating-ui.utils.mjs`)).toBe(
      'vendor-floating-ui',
    );
  });

  it('keeps milkdown and prosemirror in their own chunks', () => {
    expect(vendorChunk(`${nm}/@milkdown/kit/index.js`)).toBe('vendor-milkdown');
    expect(vendorChunk(`${nm}/prosemirror-model/dist/index.js`)).toBe(
      'vendor-prosemirror',
    );
  });
});

describe('chunkFileName', () => {
  it('places chunks made only of language-mode modules under @assets/lang/', () => {
    expect(
      chunkFileName({
        moduleIds: [
          `${nm}/@codemirror/legacy-modes/mode/clike.js`,
          `${nm}/@codemirror/lang-rust/dist/index.js`,
        ],
      }),
    ).toBe('@assets/lang/[name]-[hash].js');
  });

  it('uses the default assets location for mixed or markdown chunks', () => {
    expect(
      chunkFileName({
        moduleIds: [
          `${nm}/@codemirror/legacy-modes/mode/clike.js`,
          `${nm}/@codemirror/lang-markdown/dist/index.js`,
        ],
      }),
    ).toBe('@assets/[name]-[hash].js');

    expect(chunkFileName({ moduleIds: [`${nm}/react/index.js`] })).toBe(
      '@assets/[name]-[hash].js',
    );
  });
});
