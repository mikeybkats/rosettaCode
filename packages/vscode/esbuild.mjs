// Bundles the extension into one CommonJS file and copies the viewer build and the JSON Schema
// into media/, so the packaged .vsix has no node_modules.
import { cpSync, mkdirSync, rmSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';

const here = dirname(fileURLToPath(import.meta.url));
const require = createRequire(import.meta.url);
const withTests = process.argv.includes('--tests');

// mainFields: prefer ESM builds; jsonc-parser's UMD build uses dynamic requires that can't be bundled.
const common = { bundle: true, platform: 'node', format: 'cjs', target: 'node20', sourcemap: true, logLevel: 'warning', mainFields: ['module', 'main'] };

await build({ ...common, entryPoints: [join(here, 'src/extension.ts')], outfile: join(here, 'dist/extension.js'), external: ['vscode'], minify: !withTests });
await build({
  ...common,
  entryPoints: [join(here, 'src/cli.ts')],
  outfile: join(here, 'dist/cli.js'),
  minify: !withTests,
  banner: { js: 'var import_meta_url = require("url").pathToFileURL(__filename).href;' },
  define: { 'import.meta.url': 'import_meta_url' },
});
cpSync(require.resolve('@awt/viewer/standalone.html'), join(here, 'dist/standalone.html'));

const media = join(here, 'media');
rmSync(media, { recursive: true, force: true });
mkdirSync(media, { recursive: true });
const viewer = dirname(require.resolve('@awt/viewer/webview/viewer.js'));
cpSync(join(viewer, 'viewer.js'), join(media, 'viewer.js'));
cpSync(join(viewer, 'viewer.css'), join(media, 'viewer.css'));
cpSync(require.resolve('@awt/schema/walkthrough.schema.json'), join(media, 'walkthrough.schema.json'));

if (withTests) {
  await build({
    ...common,
    entryPoints: [join(here, 'src/test/run.ts'), join(here, 'src/test/suite/index.ts'), join(here, 'src/test/suite/extension.test.ts')],
    outdir: join(here, 'dist/test'),
    outbase: join(here, 'src/test'),
    external: ['vscode', 'mocha', '@vscode/test-electron'],
  });
}
