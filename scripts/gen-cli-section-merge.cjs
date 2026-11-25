// Writes the section merge (electron/sectionMerge.ts, its only source) into the
// generated block of cli/noteflow.js: the CLI stays one file with no dependencies.
//   node scripts/gen-cli-section-merge.cjs          rewrites the block
//   node scripts/gen-cli-section-merge.cjs --check  exit 1 when it is out of date
// tests/cli/sectionMergeGenerated.test.ts runs the same check.
const fs = require('node:fs')
const path = require('node:path')
const ts = require('typescript')

const SOURCE = path.resolve(__dirname, '..', 'electron', 'sectionMerge.ts')
const CLI = path.resolve(__dirname, '..', 'cli', 'noteflow.js')
const OPEN = '// <generated electron/sectionMerge.ts — edit that file and run: node scripts/gen-cli-section-merge.cjs>'
const CLOSE = '// </generated>'
const NAMES = ['mergeSectionText', 'mergeAgentDoc', 'DEFAULT_SECTION_CONFLICT_LABELS']

const lf = (text) => text.replace(/\r\n/g, '\n')

/** The block of the CLI for this source (LF). */
function generate(source) {
  if (/^\s*import\b/m.test(source)) throw new Error('electron/sectionMerge.ts must not import anything')
  const { outputText } = ts.transpileModule(lf(source), {
    compilerOptions: { target: ts.ScriptTarget.ES2020, module: ts.ModuleKind.ESNext, removeComments: true, newLine: ts.NewLineKind.LineFeed },
  })
  const body = outputText.replace(/^export \{\};?\n?/gm, '').replace(/^export /gm, '').trim()
  return [OPEN, `const { ${NAMES.join(', ')} } = (() => {`, body, `return { ${NAMES.join(', ')} };`, '})()', CLOSE].join('\n')
}

/** Where the block is in the CLI (LF): [start, end). */
function locate(cli) {
  const start = cli.indexOf('// <generated electron/sectionMerge.ts')
  const end = cli.indexOf(CLOSE, start)
  if (start < 0 || end < 0) throw new Error('cli/noteflow.js has no generated block of electron/sectionMerge.ts')
  return [start, end + CLOSE.length]
}

function update(cliText, source) {
  const cli = lf(cliText)
  const [start, end] = locate(cli)
  const next = cli.slice(0, start) + generate(source) + cli.slice(end)
  return cliText.includes('\r\n') ? next.replace(/\n/g, '\r\n') : next
}

module.exports = { generate, locate, update, SOURCE, CLI }

if (require.main === module) {
  const cliText = fs.readFileSync(CLI, 'utf8')
  const next = update(cliText, fs.readFileSync(SOURCE, 'utf8'))
  if (process.argv.includes('--check')) {
    if (next !== cliText) {
      console.error('cli/noteflow.js: the generated section merge is out of date — run node scripts/gen-cli-section-merge.cjs')
      process.exit(1)
    }
  } else if (next !== cliText) {
    fs.writeFileSync(CLI, next)
    console.log('cli/noteflow.js: section merge regenerated')
  } else console.log('cli/noteflow.js: section merge up to date')
}
