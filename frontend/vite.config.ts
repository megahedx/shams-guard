import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'

// Backend contract: http://localhost:8000 (REST under /api, WebSocket at /ws/live).
// Proxying keeps the browser same-origin in dev & preview (no CORS dependency).
const BACKEND = process.env.SHAMS_BACKEND ?? 'http://localhost:8000'
const proxy = {
  '/api': { target: BACKEND, changeOrigin: true },
  '/ws': { target: BACKEND.replace(/^http/, 'ws'), ws: true, changeOrigin: true },
}

export default defineConfig({
  plugins: [react(), tailwindcss()],
  server: { port: 5173, proxy },
  preview: { port: 4173, proxy },
  build: { target: 'es2022', chunkSizeWarningLimit: 900 },
})
