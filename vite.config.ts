/// <reference types="vitest/config" />
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { VitePWA } from 'vite-plugin-pwa';

// BASE_PATH is set to "/daylight-finder/" by the GitHub Pages workflow.
const base = process.env.BASE_PATH ?? '/';

export default defineConfig({
  base,
  plugins: [
    react(),
    tailwindcss(),
    VitePWA({
      registerType: 'autoUpdate',
      injectRegister: false,
      // Static icons are picked up by globPatterns below; listing them again would duplicate precache entries.
      includeManifestIcons: false,
      manifest: {
        name: 'Daylight Finder – Sunshine & Daylight Forecast',
        short_name: 'Daylight',
        description:
          'Multi-model forecast of sunshine, daylight intensity and favourable outdoor light conditions.',
        theme_color: '#0e182b',
        background_color: '#0e182b',
        display: 'standalone',
        start_url: '.',
        scope: '.',
        icons: [
          { src: 'pwa-192.png', sizes: '192x192', type: 'image/png' },
          { src: 'pwa-512.png', sizes: '512x512', type: 'image/png' },
          { src: 'pwa-512-maskable.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
      },
      workbox: {
        globPatterns: ['**/*.{js,mjs,css,html,svg,png,woff2}'],
        maximumFileSizeToCacheInBytes: 4 * 1024 * 1024,
        navigateFallback: 'index.html',
        runtimeCaching: [
          {
            // Forecast + ensemble APIs: always try the network first, fall back to the last response.
            urlPattern: ({ url }) =>
              /(^|\.)open-meteo\.com$/.test(url.hostname) && url.pathname.startsWith('/v1/'),
            handler: 'NetworkFirst',
            options: {
              cacheName: 'open-meteo-api',
              networkTimeoutSeconds: 12,
              expiration: { maxEntries: 120, maxAgeSeconds: 60 * 60 * 24 * 2 },
              cacheableResponse: { statuses: [200] },
            },
          },
          {
            urlPattern: ({ url }) => url.hostname === 'tiles.openfreemap.org',
            handler: 'StaleWhileRevalidate',
            options: {
              cacheName: 'openfreemap',
              expiration: { maxEntries: 800, maxAgeSeconds: 60 * 60 * 24 * 14 },
              cacheableResponse: { statuses: [0, 200] },
            },
          },
        ],
      },
    }),
  ],
  // The reader locates its WebAssembly file relative to its own module, which pre-bundling would move.
  optimizeDeps: { exclude: ['@openmeteo/file-reader', '@openmeteo/file-format-wasm'] },
  build: {
    target: 'es2022',
    chunkSizeWarningLimit: 1200,
    // Licences of the bundled libraries, published with the app.
    license: { fileName: 'licenses.md' },
    rollupOptions: {
      output: {
        manualChunks(id: string) {
          if (id.includes('node_modules/maplibre-gl')) return 'maplibre';
          if (id.includes('node_modules/echarts') || id.includes('node_modules/zrender')) return 'echarts';
          if (id.includes('node_modules/react') || id.includes('node_modules/scheduler')) return 'react';
          return undefined;
        },
      },
    },
  },
  test: {
    environment: 'node',
    include: ['src/**/*.test.{ts,tsx}', 'tests/**/*.test.{ts,tsx}'],
  },
});
