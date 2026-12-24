import { defineConfig } from 'vitest/config'

export default defineConfig({
  test: {
    projects: [
      { test: { name: 'unit', include: ['tests/*.test.ts'] } },
      // Drives the input element in a real browser; see tests/browser/browser.ts.
      { test: { name: 'browser', include: ['tests/browser/*.test.ts'], testTimeout: 20_000, hookTimeout: 60_000 } },
    ],
  },
})
