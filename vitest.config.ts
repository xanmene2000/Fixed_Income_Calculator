import { defineConfig } from 'vitest/config'
import { fileURLToPath } from 'node:url'

const r = (p: string) => fileURLToPath(new URL(p, import.meta.url))

export default defineConfig({
  resolve: {
    alias: {
      '@core': r('./src/core'),
      '@tax': r('./src/tax'),
      '@indexers': r('./src/indexers'),
      '@products': r('./src/products'),
      '@market': r('./src/market'),
      '@compare': r('./src/compare'),
      '@fgc': r('./src/fgc'),
    },
  },
  test: {
    include: ["tests/**/*.test.ts"],
    coverage: {
      provider: 'v8',
      thresholds: {
        // Não negociável: tributação e indexadores são onde o erro custa dinheiro.
        'src/tax/**': { branches: 100, functions: 100, lines: 100, statements: 100 },
        'src/indexers/**': { branches: 100, functions: 100, lines: 100, statements: 100 },
      },
    },
  },
})
