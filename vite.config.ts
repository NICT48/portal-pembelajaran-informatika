import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { VitePWA } from 'vite-plugin-pwa'

export default defineConfig({
  build: {
    rollupOptions: {
      output: {
        manualChunks: {
          'react-vendor': ['react', 'react-dom'],
          'supabase-vendor': ['@supabase/supabase-js'],
        },
      },
    },
  },
  plugins: [
    react(),
    VitePWA({
      registerType: 'autoUpdate',
      injectRegister: 'auto',
      includeAssets: ['favicon.png', 'logo-icon.png', 'icon.svg', 'icon-192.png', 'icon-512.png'],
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
        globIgnores: ['**/logo-full*.png'],
        maximumFileSizeToCacheInBytes: 4 * 1024 * 1024,
        cleanupOutdatedCaches: true,
        clientsClaim: true,
        skipWaiting: true,
        runtimeCaching: [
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

