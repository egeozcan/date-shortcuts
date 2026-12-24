import { defineConfig } from 'tsdown'

const locales = ['de', 'en', 'es', 'fr', 'it', 'nl', 'pt', 'tr']

export default defineConfig({
  entry: {
    index: './src/index.ts',
    core: './src/core-entry.ts',
    element: './src/element.ts',
    ...Object.fromEntries(locales.map((name) => [`locales/${name}`, `./src/locales/${name}.ts`])),
  },
  platform: 'neutral',
  target: 'es2022',
  format: ['esm', 'cjs'],
  dts: true,
})
