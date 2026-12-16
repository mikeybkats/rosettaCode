import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';
import { viteSingleFile } from 'vite-plugin-singlefile';

const alias = { '@awt/schema': fileURLToPath(new URL('../schema/src/index.ts', import.meta.url)) };

// Two builds from one source:
//   vite build                 -> dist/standalone/index.html, one self-contained file (rosetta export --html)
//   vite build --mode webview  -> dist/webview/viewer.js + viewer.css, loaded by the VS Code webview
export default defineConfig(({ mode }) =>
  mode === 'webview'
    ? {
        resolve: { alias },
        define: { 'process.env.NODE_ENV': '"production"' },
        build: {
          outDir: 'dist/webview',
          emptyOutDir: true,
          lib: { entry: 'src/main.ts', formats: ['iife'], name: 'AwtViewer', fileName: () => 'viewer.js', cssFileName: 'viewer' },
        },
      }
    : {
        resolve: { alias },
        plugins: [viteSingleFile()],
        build: { outDir: 'dist/standalone', emptyOutDir: true, chunkSizeWarningLimit: 5000 },
      },
);
