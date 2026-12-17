// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * Vite config of the Mnemosyne OS interface: serves and builds the renderer only.
 * The window, the bridge (window.mnemo) and the engine come from the installed app,
 * which loads this interface from http://localhost:5179 when its
 * Settings › Developer › Personal interface setting points there. Opened in a
 * plain browser, the page gets a fake bridge with empty data instead.
 */
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { resolve } from 'node:path';
import { readFileSync } from 'node:fs';
import { isMujocoGlue, patchMujocoGlue } from './src/renderer/src/components/canvas/physics/mujocoNoEval';

const pkg = JSON.parse(readFileSync(resolve(__dirname, '../../package.json'), 'utf8')) as { version: string };

/**
 * MuJoCo's Embind glue compiles its invokers with `new Function`, which the
 * renderer CSP refuses. Replace both sites with closures at build time.
 */
/**
 * Loads the browser preview's fake bridge ahead of main.tsx on every page.
 * It installs itself only when no app gives the real window.mnemo.
 */
function previewBridge() {
  return {
    name: 'preview-bridge',
    transformIndexHtml: {
      order: 'pre' as const,
      handler: () => [{ tag: 'script', attrs: { type: 'module', src: '/src/preview/installPreview.ts' }, injectTo: 'head-prepend' as const }],
    },
  };
}

function mujocoNoEval() {
  return {
    name: 'mujoco-no-eval',
    enforce: 'pre' as const,
    transform(code: string, id: string) {
      if (!isMujocoGlue(id)) return null;
      return { code: patchMujocoGlue(code), map: null };
    },
  };
}

export default defineConfig({
  define: {
    __APP_VERSION__: JSON.stringify(pkg.version),
  },
  optimizeDeps: {
    exclude: [
      // Pre-bundling skips plugin transforms: the glue must reach mujocoNoEval.
      '@mujoco/mujoco',
      // Pre-bundled together, these files form one chunk that Windows Defender
      // has flagged as a script trojan and quarantined; served one by one they pass.
      'three/examples/jsm/postprocessing/EffectComposer.js',
      'three/examples/jsm/postprocessing/RenderPass.js',
      'three/examples/jsm/postprocessing/UnrealBloomPass.js',
      'three/examples/jsm/postprocessing/OutputPass.js',
    ],
  },
  plugins: [react(), mujocoNoEval(), previewBridge()],
  resolve: {
    alias: [
      { find: '@', replacement: resolve(__dirname, 'src/renderer/src') },
      { find: /^@mnemosyne_os\/avatar$/, replacement: resolve(__dirname, '../../packages/avatar/src/index.ts') },
      { find: /^@mnemosyne_os\/avatar\/(.*)$/, replacement: resolve(__dirname, '../../packages/avatar/src/$1') },
      { find: /^@mnemosyne-workspace\/widget-docs$/, replacement: resolve(__dirname, '../../packages/widget-docs/src/index.ts') },
      { find: /^@mnemosyne-workspace\/widget-docs\/node$/, replacement: resolve(__dirname, '../../packages/widget-docs/src/node.ts') },
      { find: /^@mnemosyne-workspace\/widget-docs\/(.*)$/, replacement: resolve(__dirname, '../../packages/widget-docs/src/$1') },
    ],
  },
  root: resolve(__dirname, 'src/renderer'),
  build: {
    outDir: resolve(__dirname, 'dist'),
    emptyOutDir: true,
    rollupOptions: {
      input: {
        main: resolve(__dirname, 'src/renderer/index.html'),
        filmRender: resolve(__dirname, 'src/renderer/film-render.html'),
        noteFilmRender: resolve(__dirname, 'src/renderer/note-film-render.html'),
      },
    },
  },
  // The app accepts http://localhost:<port> only. Strict: a port that drifts
  // is an origin that changes, and the interface's localStorage with it.
  server: { host: 'localhost', port: 5179, strictPort: true },
  preview: { host: 'localhost', port: 5179, strictPort: true },
});
