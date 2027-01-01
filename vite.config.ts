/// <reference types="vitest/config" />

import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import { VitePWA } from "vite-plugin-pwa";
import { NAVIGATE_FALLBACK_DENYLIST } from "./src/constants/pwa";

// https://vite.dev/config/
export default defineConfig({
  optimizeDeps: {
    // Vite scans every HTML file under the root by default. The extension's
    // pages would then pull a second React from extension/node_modules.
    entries: ["index.html", "ms-auth.html"],
    // Whistle resolves its worker and WASM relative to import.meta.url, which
    // dependency pre-bundling would break in development.
    exclude: ["cactus-needle"],
  },
  plugins: [
    tailwindcss(),
    react(),
    VitePWA({
      registerType: "autoUpdate",
      includeAssets: ["vite.svg", "icon-192x192.png", "icon-512x512.png"],
      manifest: {
        name: "Ollie Reader",
        short_name: "Ollie",
        description: "A PDF reader application",
        theme_color: "#000000",
        background_color: "#ffffff",
        display: "standalone",
        icons: [
          {
            src: "icon-192x192.png",
            sizes: "192x192",
            type: "image/png",
          },
          {
            src: "icon-512x512.png",
            sizes: "512x512",
            type: "image/png",
          },
        ],
      },
      workbox: {
        globPatterns: ["**/*.{js,css,html,ico,png,webp,svg,woff,woff2}"],
        globIgnores: ["**/exams/images/**"],
        // Real static files (exam paper PDFs/JPG) must reach the network;
        // without this the SPA navigateFallback answers them with index.html.
        navigateFallbackDenylist: NAVIGATE_FALLBACK_DENYLIST,
        maximumFileSizeToCacheInBytes: 4 * 1024 * 1024,
        runtimeCaching: [
          {
            urlPattern: /\/exams\/images\/.*\.png$/,
            // Filenames are stable across corrected crops: serve cached immediately,
            // then refresh in the background so a deployment cannot stay stale for a year.
            handler: "StaleWhileRevalidate",
            options: {
              cacheName: "exam-image-cache",
              expiration: {
                maxEntries: 40,
                maxAgeSeconds: 60 * 60 * 24 * 365, // 1 year
              },
              cacheableResponse: {
                statuses: [0, 200],
              },
            },
          },
          {
            urlPattern: /^https:\/\/fonts\.googleapis\.com\/.*/i,
            handler: "CacheFirst",
            options: {
              cacheName: "google-fonts-cache",
              expiration: {
                maxEntries: 10,
                maxAgeSeconds: 60 * 60 * 24 * 365, // 1 year
              },
              cacheableResponse: {
                statuses: [0, 200],
              },
            },
          },
          {
            urlPattern: /\/transcripts\/.*\.json$/,
            handler: "CacheFirst",
            options: {
              cacheName: "transcript-cache",
              expiration: {
                maxEntries: 70,
                maxAgeSeconds: 60 * 60 * 24 * 365, // 1 year
              },
              cacheableResponse: {
                statuses: [0, 200],
              },
            },
          },
        ],
      },
    }),
  ],
  build: {
    rollupOptions: { input: ["index.html", "ms-auth.html"] },
  },
  test: {
    environment: "jsdom",
    globals: true,
    include: ["src/**/*.test.ts", "src/**/*.test.tsx", "tests/**/*.test.ts"],
  },
});
