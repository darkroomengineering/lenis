import { fileURLToPath } from 'node:url'
import { playwright } from '@vitest/browser-playwright'
import { defineConfig } from 'vitest/config'

const source = (path: string) =>
  fileURLToPath(new URL(`./packages/${path}/index.ts`, import.meta.url))

export default defineConfig({
  resolve: {
    // The packages import each other by their published names. The tests run
    // on the sources, so every import has to reach the same `Lenis` class.
    alias: [
      { find: /^lenis$/, replacement: source('core') },
      { find: /^lenis\/snap$/, replacement: source('snap') },
      { find: /^lenis\/react$/, replacement: source('react') },
      { find: /^lenis\/sync$/, replacement: source('sync') },
    ],
  },
  optimizeDeps: {
    // Vite reloads the page when it meets a new dependency in the middle of a
    // run, and the test files loading at that moment fail
    include: [
      'react',
      'react-dom/client',
      'react/jsx-dev-runtime',
      'vue',
      'vitest/browser',
    ],
  },
  test: {
    include: ['packages/**/*.test.{ts,tsx}'],
    browser: {
      enabled: true,
      headless: true,
      provider: playwright(),
      instances: [
        { browser: 'chromium' },
        { browser: 'firefox' },
        { browser: 'webkit' },
      ],
    },
  },
})
