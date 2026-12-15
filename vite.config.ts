import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import path from 'path';
import {defineConfig} from 'vite';

export default defineConfig(({ mode }) => {
  // `vite build --mode offline` (see scripts/build-offline.mjs): one script and one stylesheet,
  // nothing split or left as a separate file, so they can be inlined into a single index.html
  // that opens from a double-click (file://).
  const offline = mode === 'offline';
  return {
    base: offline ? './' : '/',
    plugins: [react(), tailwindcss()],
    resolve: {
      dedupe: ['react', 'react-dom', 'three'],
      alias: {
        '@': path.resolve(import.meta.dirname, '.'),
      },
    },
    optimizeDeps: {
      include: [
        'react',
        'react-dom',
        'react-dom/client',
        'react/jsx-runtime',
        'react/jsx-dev-runtime',
        'lucide-react',
        'three',
        'three/examples/jsm/geometries/RoundedBoxGeometry.js',
        'three/examples/jsm/utils/BufferGeometryUtils.js',
        'three/examples/jsm/loaders/GLTFLoader.js',
      ],
    },
    build: offline
      ? {
          outDir: 'dist-offline',
          emptyOutDir: true,
          assetsInlineLimit: Number.MAX_SAFE_INTEGER,
          cssCodeSplit: false,
          chunkSizeWarningLimit: 4000,
          copyPublicDir: false, // the manifest and home-screen icons only work from a web server
          rolldownOptions: { output: { codeSplitting: false } },
        }
      : {
          // three.js core is ~600 kB minified (~150 kB gzipped); warn about anything bigger.
          chunkSizeWarningLimit: 620,
          rolldownOptions: {
            output: {
              // Libraries and heavy subsystems go in their own chunks so browsers keep them
              // cached across updates and the main entry bundle stays lean.
              codeSplitting: {
                groups: [
                  // three's add-ons (examples/jsm) stay with whoever imports them, so a dynamic import
                  // (GLTFLoader in modelLoader.ts) stays its own chunk.
                  { name: 'three', test: /node_modules[\\/]three[\\/](?!examples[\\/])/ },
                  { name: 'react', test: /node_modules[\\/](react|react-dom|scheduler)[\\/]/ },
                  { name: 'lucide', test: /node_modules[\\/]lucide-react[\\/]/ },
                  { name: 'graphics', test: /[\\/]src[\\/]graphics[\\/]/ },
                  { name: 'audio', test: /[\\/]src[\\/]audio[\\/]/ },
                  { name: 'i18n', test: /[\\/]src[\\/]i18n[\\/]/ },
                ],
              },
            },
          },
        },
    server: {
      port: 3000,
      host: '0.0.0.0',
      // HMR is disabled in AI Studio via DISABLE_HMR env var.
      // Do not modify—file watching is disabled to prevent flickering during agent edits.
      hmr: process.env.DISABLE_HMR !== 'true',
      // Disable file watching when DISABLE_HMR is true to save CPU during agent edits.
      watch: process.env.DISABLE_HMR === 'true' ? null : {},
    },
  };
});
