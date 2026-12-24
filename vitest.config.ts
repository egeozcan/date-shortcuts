import { defineConfig } from 'vitest/config'

export default defineConfig({
  test: {
    projects: [
      // Some tests read thousands of texts, which takes seconds on a busy machine.
      { test: { name: 'unit', include: ['tests/*.test.ts'], testTimeout: 20_000 } },
      // Drives the input element in a real browser; see tests/browser/browser.ts.
      { test: { name: 'browser', include: ['tests/browser/*.test.ts'], testTimeout: 20_000, hookTimeout: 60_000 } },
    ],
  },
})
