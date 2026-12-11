// How the web's copies of the app's pure brain modules are made (shared by build-brain.mjs, which
// writes them, and the app's test tests/components/brainWebSync.test.ts, which checks them).
//
// The copy itself (header + rewritten relative imports, pure modules only) is web-copy.mjs.

import { lf, rewriteCopy } from './web-copy.mjs'

/** app module (src/components/Brain/) → its copy (docs/src/brain/) */
export const COPIES = {
  'brainMesh.ts': 'mesh.ts',
  'assignVertices.ts': 'assign.ts',
  'brainData.ts': 'data.ts',
  'brainBuffers.ts': 'buffers.ts',
  'brainLook.ts': 'look.ts',
  'brainShaders.ts': 'shaders.ts',
}

/** relative imports the copies may have, and where they point on the web side */
export const IMPORTS = {
  './brainMesh': './mesh',
  './assignVertices': './assign',
  './brainData': './data',
  './brainBuffers': './buffers',
  './brainLook': './look',
  './brainShaders': './shaders',
  './useBrainGraph': './graph', // types only: the web keeps its own copy of the graph model types
}

export { lf }

/** The web copy of the app module `from` (a key of COPIES) whose source is `src`. */
export function toWebCopy(from, src) {
  const header =
    `// GENERATED — copied from src/components/Brain/${from} by docs/scripts/build-brain.mjs.\n` +
    `// Do not edit here: change the app's module and run \`npm run brain\` in docs/.\n\n`
  return rewriteCopy(from, src, { imports: IMPORTS, header, where: 'IMPORTS in docs/scripts/brain-sync.mjs' })
}
