import { transformWithEsbuild, type Plugin } from 'vite'
import { defineConfig } from 'vitest/config'

// Some tests import the website's TypeScript (docs/src/**) to check it stays in step with the
// app. Vite's esbuild plugin would read the nearest tsconfig.json, docs/tsconfig.json, which
// extends `astro/tsconfigs/strict` from docs/node_modules: the CI installs only the root
// dependencies, so the import failed there. TS under docs/ skips that plugin and is
// transpiled here with an inline tsconfig (as a string, so Vite looks for no tsconfig file)
// holding the fields of docs/tsconfig.json that change the output.
const SEP = String.raw`[\\/]`
const DOCS_TS = new RegExp(
  '^' + __dirname.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/\\\\|\//g, SEP) +
    `${SEP}docs${SEP}(?!node_modules${SEP}).*\\.(?:m?ts|tsx)$`,
  'i',
)
const DOCS_TSCONFIG = JSON.stringify({
  compilerOptions: { target: 'ESNext', verbatimModuleSyntax: true, jsx: 'react-jsx', jsxImportSource: 'react' },
})

function docsTypeScript(): Plugin {
  return {
    name: 'noteflow:docs-ts',
    async transform(code, id) {
      const file = id.split('?')[0]
      if (!DOCS_TS.test(file)) return
      const loader = file.endsWith('.tsx') ? 'tsx' : 'ts'
      const result = await transformWithEsbuild(code, file, { loader, tsconfigRaw: DOCS_TSCONFIG })
      return { code: result.code, map: result.map }
    },
  }
}

// Tests live in tests/ (outside src/ and electron/) so they never leak into
// dist/ or dist-electron/. Most of the covered logic is node-safe, so the
// default environment is node. A test that needs a DOM (the md ↔ editor round
// trip on the real TipTap schema, tests/lib/editorRoundTrip.test.ts) opts in
// per file with a `// @vitest-environment happy-dom` comment.
export default defineConfig({
  plugins: [docsTypeScript()],
  // Replaces Vite's default exclude (/\.js$/), which never meets the default include (ts/tsx/mts).
  esbuild: { exclude: DOCS_TS },
  test: {
    environment: 'node',
    globals: true,
    include: ['tests/**/*.test.ts'],
    setupFiles: ['tests/helpers/agentSession.setup.ts', 'tests/helpers/isolatedConfig.setup.ts'],
    // Excalidraw (tests/lib/drawingExcalidrawRoundTrip.test.ts) imports JSON and CSS the
    // way a bundler resolves them: let Vite transform it instead of Node loading it raw.
    server: { deps: { inline: [/@excalidraw\//, 'open-color'] } },
  },
})
