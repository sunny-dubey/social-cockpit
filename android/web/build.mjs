/** Bundles the shared filter and panel code into the app's assets. */
import { copyFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import preact from '@preact/preset-vite';
import { build } from 'vite';

const here = (path) => fileURLToPath(new URL(path, import.meta.url));
const outDir = here('../app/src/main/assets');

/** Adds styles from script, in a way X's content rules cannot block. */
const cssInScript = {
  name: 'css-in-script',
  enforce: 'pre',
  async resolveId(id, importer) {
    if (!id.endsWith('.css')) return;
    const found = await this.resolve(id, importer, { skipSelf: true });
    return found && `\0sheet:${found.id}.js`;
  },
  async load(id) {
    if (!id.startsWith('\0sheet:')) return;
    const css = await this.fs.readFile(id.slice(7, -3), { encoding: 'utf8' });
    return `const sheet = new CSSStyleSheet(); sheet.replaceSync(${JSON.stringify(css)});
if (window.top === window) document.adoptedStyleSheets = [...document.adoptedStyleSheets, sheet];`;
  },
};

for (const name of ['feed', 'panel'])
  await build({
    configFile: false,
    root: here('.'),
    logLevel: 'warn',
    plugins: [cssInScript, preact()],
    resolve: { alias: { 'wxt/browser': here(`./${name}-browser.ts`) } },
    define: { 'process.env.NODE_ENV': '"production"', 'import.meta.env.PHONE': 'true' },
    build: {
      outDir, emptyOutDir: false, target: 'chrome123',
      lib: { entry: here(name === 'feed' ? './feed.ts' : '../../entrypoints/sidepanel/main.tsx'), formats: ['iife'], name: `cockpit_${name}`, fileName: () => `${name}.js` },
    },
  });
await copyFile(here('./panel.html'), `${outDir}/panel.html`);
