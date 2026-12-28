import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'
import { createGeminiMiddleware } from './server/gemini-api.js'

const geminiApiPlugin = {
  name: 'seven-labs-gemini-api',
  configureServer(server) {
    server.middlewares.use(createGeminiMiddleware())
  },
  configurePreviewServer(server) {
    server.middlewares.use(createGeminiMiddleware())
  },
}

export default defineConfig({
  plugins: [react(), geminiApiPlugin],
  server: {
    headers: {
      'Cross-Origin-Embedder-Policy': 'credentialless',
      'Cross-Origin-Opener-Policy': 'same-origin',
    },
  },
  preview: {
    headers: {
      'Cross-Origin-Embedder-Policy': 'credentialless',
      'Cross-Origin-Opener-Policy': 'same-origin',
    },
  },
})
