import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { VitePWA } from 'vite-plugin-pwa'

// https://vite.dev/config/
export default defineConfig({
  plugins: [
    react(),
    // Service worker: the first visit downloads and keeps every file the app needs, including the
    // OpenCV and Tesseract engines and the OCR model; afterwards the app works fully offline.
    // Files are tracked by content hash, so a new deploy only re-downloads what changed.
    VitePWA({
      registerType: 'autoUpdate',
      manifest: {
        name: 'Sudoku',
        short_name: 'Sudoku',
        description: 'Play Sudoku, solve any puzzle, or scan one from a photo. Works offline.',
        theme_color: '#eef0ec',
        background_color: '#eef0ec',
        display: 'standalone',
        icons: [
          { src: 'icon-192.png', sizes: '192x192', type: 'image/png' },
          { src: 'icon-512.png', sizes: '512x512', type: 'image/png' },
          { src: 'icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
      },
      workbox: {
        // (The manifest and its icons are added by the plugin itself.)
        globPatterns: ['**/*.{js,css,html,svg,woff2,traineddata}'],
        // Only browsers without WebAssembly SIMD need the plain core; cache it when first used.
        globIgnores: ['**/tesseract-core-lstm.wasm.js'],
        maximumFileSizeToCacheInBytes: 16 * 1024 * 1024, // opencv.js is ~11 MB
        runtimeCaching: [{
          urlPattern: /tesseract-core-lstm\.wasm\.js$/,
          handler: 'CacheFirst',
          options: { cacheName: 'ocr-fallback-core' },
        }],
      },
    }),
  ],
  base: '/sudoku/',
})
