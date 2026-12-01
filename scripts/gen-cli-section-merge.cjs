// Writes the pure modules the CLI shares with the app (MODULES: the merges of
// a section, of note.md and of a root metadata JSON, the base store; electron/ is their only source) into their
// generated blocks of cli/noteflow.js: the CLI stays one file with no dependencies.
//   node scripts/gen-cli-section-merge.cjs          rewrites the blocks
//   node scripts/gen-cli-section-merge.cjs --check  exit 1 when one is out of date
// tests/cli/sectionMergeGenerated.test.ts runs the same check.
const fs = require('node:fs')
const path = require('node:path')
const ts = require('typescript')

const ROOT = path.resolve(__dirname, '..')
const CLI = path.join(ROOT, 'cli', 'noteflow.js')
const CLOSE = '// </generated>'
const MODULES = [
  { source: 'electron/sectionMerge.ts', names: ['mergeSectionText', 'mergeAgentDoc', 'DEFAULT_SECTION_CONFLICT_LABELS', 'agentClaimToken', 'agentClaimId'] },
  {
    source: 'electron/anchorMerge.ts',
    names: ['mergeAnchorTexts', 'anchorsUnmergeable', 'anchorOnlyStamps', 'relistAnchorSections', 'settleAnchorUpload', 'encryptedOverPlain'],
  },
  { source: 'electron/metadataMerge.ts', names: ['mergeMetadata'] },
  {
    source: 'electron/baseStore.ts',
    names: ['openBaseStore', 'forgetStoresOfDir', 'applyBaseMoves', 'addSent', 'dropSent', 'parseFileBase', 'markRevived', 'clearRevived', 'BaseStoreUnavailableError'],
  },
]
const SOURCE = path.join(ROOT, MODULES[0].source)

const lf = (text) => text.replace(/\r\n/g, '\n')
const open = (mod) => `// <generated ${mod.source}`

/** The block of the CLI for this source (LF). */
function generate(source, mod = MODULES[0]) {
  if (/^\s*import\b/m.test(source)) throw new Error(`${mod.source} must not import anything`)
  const { outputText } = ts.transpileModule(lf(source), {
    compilerOptions: { target: ts.ScriptTarget.ES2020, module: ts.ModuleKind.ESNext, removeComments: true, newLine: ts.NewLineKind.LineFeed },
  })
  const body = outputText.replace(/^export \{\};?\n?/gm, '').replace(/^export /gm, '').trim()
  const names = mod.names.join(', ')
  return [
    `${open(mod)} — edit that file and run: node scripts/gen-cli-section-merge.cjs>`,
    `const { ${names} } = (() => {`, body, `return { ${names} };`, '})()', CLOSE,
  ].join('\n')
}

/** Where the block is in the CLI (LF): [start, end). */
function locate(cli, mod = MODULES[0]) {
  const start = cli.indexOf(open(mod))
  const end = cli.indexOf(CLOSE, start)
  if (start < 0 || end < 0) throw new Error(`cli/noteflow.js has no generated block of ${mod.source}`)
  return [start, end + CLOSE.length]
}

/** The CLI with every block regenerated. */
function update(cliText) {
  let cli = lf(cliText)
  for (const mod of MODULES) {
    const [start, end] = locate(cli, mod)
    cli = cli.slice(0, start) + generate(fs.readFileSync(path.join(ROOT, mod.source), 'utf8'), mod) + cli.slice(end)
  }
  return cliText.includes('\r\n') ? cli.replace(/\n/g, '\r\n') : cli
}

module.exports = { generate, locate, update, MODULES, SOURCE, CLI }

if (require.main === module) {
  const cliText = fs.readFileSync(CLI, 'utf8')
  const next = update(cliText)
  if (process.argv.includes('--check')) {
    if (next !== cliText) {
      console.error('cli/noteflow.js: a generated block is out of date — run node scripts/gen-cli-section-merge.cjs')
      process.exit(1)
    }
  } else if (next !== cliText) {
    fs.writeFileSync(CLI, next)
    console.log('cli/noteflow.js: generated blocks rewritten')
  } else console.log('cli/noteflow.js: generated blocks up to date')
}
