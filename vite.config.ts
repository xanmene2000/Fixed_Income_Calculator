import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { fileURLToPath } from 'node:url'

const r = (p: string) => fileURLToPath(new URL(p, import.meta.url))

export default defineConfig({
  plugins: [react()],
  resolve: {
    alias: {
      '@core': r('./src/core'),
      '@tax': r('./src/tax'),
      '@indexers': r('./src/indexers'),
      '@products': r('./src/products'),
      '@market': r('./src/market'),
      '@compare': r('./src/compare'),
      '@fgc': r('./src/fgc'),
      '@app': r('./src/app'),
    },
  },
  // Site estático: sem backend, publicável em qualquer host.
  build: { outDir: 'dist', sourcemap: true },
})
