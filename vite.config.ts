import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { VitePWA } from 'vite-plugin-pwa'

export default defineConfig({
  build: {
    chunkSizeWarningLimit: 700,
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (!id.includes('node_modules')) return
          if (id.includes('pdfjs-dist') || id.includes('react-pdf')) {
            return 'pdf-vendor'
          }
          if (id.includes('@supabase')) {
            return 'supabase-vendor'
          }
          if (
            id.includes('react-dom') ||
            id.includes('scheduler') ||
            /[\\/]node_modules[\\/]react[\\/]/.test(id)
          ) {
            return 'react-vendor'
          }
        },
      },
    },
  },
  plugins: [
    react(),
    VitePWA({
      registerType: 'autoUpdate',
      injectRegister: 'auto',
      // Seluruh ikon (png/svg/ico) sudah tertangkap globPatterns agar tidak ganda di dist/sw.js
      manifest: {
        name: 'Portal Pembelajaran Informatika',
        short_name: 'Informatika',
        lang: 'id',
        description: 'Portal pembelajaran, materi PDF, dan pengumpulan tugas Informatika.',
        theme_color: '#059669',
        background_color: '#EEF6F4',
        display: 'standalone',
        orientation: 'portrait',
        start_url: '/',
        scope: '/',
        icons: [
          {
            src: '/icon-192.png',
            sizes: '192x192',
            type: 'image/png',
            purpose: 'any maskable',
          },
          {
            src: '/icon-512.png',
            sizes: '512x512',
            type: 'image/png',
            purpose: 'any maskable',
          },
          {
            src: '/icon.svg',
            sizes: 'any',
            type: 'image/svg+xml',
          },
        ],
      },
      workbox: {
        // Simpan permanen seluruh JS, CSS, HTML, font, ikon, dan worker PDF (.mjs)
        globPatterns: ['**/*.{js,css,html,ico,png,svg,mjs,woff2}'],
        navigateFallbackDenylist: [
          /^\/(sw\.js|workbox-.*\.js|registerSW\.js|manifest\.webmanifest|robots\.txt|sitemap\.xml|llms\.txt|fc9d55100ea56a937b9c4403f91f7d68\.txt)$/i,
        ],
        // Pindahkan pdf.worker (~1.27 MB) ke runtimeCaching agar instalasi awal PWA ringan
        globIgnores: ['**/logo-full*.*', '**/pdf.worker*.mjs'],
        maximumFileSizeToCacheInBytes: 4 * 1024 * 1024,
        cleanupOutdatedCaches: true,
        clientsClaim: true,
        skipWaiting: true,
        runtimeCaching: [
          {
            // Simpan permanen worker PDF saat pertama kali siswa membuka materi PDF
            urlPattern: /\/assets\/pdf\.worker.*\.mjs$/i,
            handler: 'CacheFirst',
            options: {
              cacheName: 'pdf-worker-cache',
              expiration: {
                maxEntries: 2,
                maxAgeSeconds: 60 * 60 * 24 * 90,
              },
              cacheableResponse: {
                statuses: [0, 200],
              },
            },
          },
          {
            // Jangan cache request API & signed URL Supabase agar data selalu segar
            urlPattern: /^https:\/\/.*\.supabase\.co\/.*/i,
            handler: 'NetworkOnly',
          },
        ],
      },
    }),
  ],
})
