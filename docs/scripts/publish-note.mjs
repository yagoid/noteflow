// Publishes (or republishes) a NoteFlow note as a post of the web: /notes/<slug>.
//
//   npm run publish-note -- "<title>" --group "<group>" --slug <slug> [--lang es]
//                           [--description "..."] [--hide "<section>"]... [--show "<section>"]...
//                           [--yes] [--dir <note folder>]
//                           [--cta-title "..."] [--cta-text "..."] [--cta-prompt "..."]
//                           [--cta-web-prompt "... {url} ..."] [--translation-of <slug>]
//
// 1. Finds the note folder with `noteflow path "<title>" --json` (read-only: the CLI writes to the
//    real NoteFlow Cloud account, so this script never runs a command that writes). `--dir` skips
//    the CLI and reads that v2 folder directly.
// 2. Copies to docs/src/content/notes/<slug>/ only what the web shows: note.md, the .md of each
//    section listed in its frontmatter and the relative images they reference. Never agent.md,
//    history or anything else in the folder. Encrypted notes are refused.
//    The copy differs from the original in three ways: the 🤖 agent markers are removed from the
//    tasks (the app's own clearAgentMarkersInContent), the sections hidden with --hide are left
//    out (files and frontmatter entries; --show brings one back), and note.md loses the keys
//    that only mean something in the author's notes folder (group, folder, favorited, archived,
//    localOnly, expiresAt). Images: only image files inside the folder.
// 3. Writes publish.json (what only the web needs: { slug, group, lang, description, date,
//    hiddenSections?, cta?, translationOf? }). `cta` replaces the title/text of the card at the end of the post
//    and adds the prompt of its third step; `webPrompt` replaces the prompt of its "without
//    installing anything" tab, where {url} becomes the note's .md ({ title?, text?, prompt?,
//    webPrompt? }, in the post's language; an empty flag value removes that field). Republishing = running it again: the copy is
//    replaced, publish.json keeps its date and whatever the flags don't change.
// 4. Warns about links to notes or sections that are not published (the page draws them as text),
//    lists the sections and asks for confirmation (--yes skips it). Nothing goes live until the
//    folder is committed and pushed.
// 5. Translations (the other language version of a post) are post folders of their own, kept by
//    hand in the repo, not notes in NoteFlow: the translation's publish.json names its original
//    (`translationOf`, kept on republishing; --translation-of sets it, an empty value removes it)
//    and both share section ids and order. Republishing an original says which translation has to
//    be brought up to date; a link that does not hold (note-translations.mjs) is a warning here
//    and in the build.

import { build } from 'esbuild'
import yaml from 'js-yaml'
import { execFileSync } from 'node:child_process'
import { existsSync } from 'node:fs'
import { copyFile, mkdir, readdir, readFile, rm, writeFile } from 'node:fs/promises'
import { dirname, join, normalize, relative, resolve, sep } from 'node:path'
import { createInterface } from 'node:readline/promises'
import { fileURLToPath } from 'node:url'
import { pairTranslations } from './note-translations.mjs'

const DOCS = join(dirname(fileURLToPath(import.meta.url)), '..')
const POSTS = join(DOCS, 'src', 'content', 'notes')
const SLUG_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/
const LANGS = ['en', 'es']
/** note.md keys that only mean something in the author's notes folder (single-line scalars). */
const PRIVATE_KEYS = ['group', 'folder', 'favorited', 'archived', 'localOnly', 'expiresAt']
// Same pattern as the app (src/lib/sectionRelations.ts): an optional title ("card") never ends up in the section id.
const RELATION_RE = /\[([^\]]+)\]\(noteflow:\/\/([^/)]+)\/([^)]+?)(?:[ \t]+"([^"\n]*)")?\)/g
const IMAGE_RE = /!\[[^\]]*\]\(([^)\s]+)\)/g
/** What a section may pull in as an image: image files only (same list as MIME of src/notes/load.ts). */
const IMAGE_EXT_RE = /\.(png|jpe?g|gif|webp|svg|avif)$/i

const lf = (s) => s.replace(/\r\n/g, '\n')
const fail = (msg) => { console.error(`publish-note: ${msg}`); process.exit(1) }

function parseArgs(argv) {
  const opts = { hide: [], show: [] }
  const rest = []
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]
    const value = () => {
      const v = argv[++i]
      if (v === undefined) fail(`${a} needs a value`)
      return v
    }
    if (a === '--group') opts.group = value()
    else if (a === '--slug') opts.slug = value()
    else if (a === '--lang') opts.lang = value()
    else if (a === '--description') opts.description = value()
    else if (a === '--hide') opts.hide.push(value())
    else if (a === '--show') opts.show.push(value())
    else if (a === '--dir') opts.dir = value()
    else if (a === '--cta-title') opts.ctaTitle = value()
    else if (a === '--cta-text') opts.ctaText = value()
    else if (a === '--cta-prompt') opts.ctaPrompt = value()
    else if (a === '--cta-web-prompt') opts.ctaWebPrompt = value()
    else if (a === '--translation-of') opts.translationOf = value()
    else if (a === '--yes' || a === '-y') opts.yes = true
    else if (a.startsWith('--')) fail(`unknown option ${a}`)
    else rest.push(a)
  }
  opts.title = rest.join(' ').trim()
  return opts
}

/** The app's agent-task helpers (the web's synced copy), bundled on the fly: they are TypeScript. */
async function loadAgentTasks() {
  const out = await build({
    entryPoints: [join(DOCS, 'src', 'notes', 'lib', 'agentTasks.ts')],
    bundle: true, format: 'esm', platform: 'neutral', write: false, logLevel: 'warning',
  })
  return import(`data:text/javascript;base64,${Buffer.from(out.outputFiles[0].text).toString('base64')}`)
}

/**
 * How to run the CLI without a shell (a title is passed as one argument, never parsed by cmd/sh).
 * On Windows `noteflow` is noteflow.cmd, which only runs `node noteflow.js`: run that script with
 * this Node instead (Node refuses to spawn a .cmd without a shell).
 */
function cliCommand() {
  if (process.platform !== 'win32') return ['noteflow', []]
  let cmd
  try {
    cmd = execFileSync('where', ['noteflow.cmd'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).split(/\r?\n/).find(Boolean)
  } catch { /* not on PATH */ }
  const js = cmd && join(dirname(cmd), 'noteflow.js')
  if (!js || !existsSync(js)) fail('the NoteFlow CLI is not on PATH (or pass --dir <note folder>)')
  return [process.execPath, [js]]
}

function noteDirFromCli(title) {
  const [bin, pre] = cliCommand()
  let out
  try {
    out = execFileSync(bin, [...pre, 'path', title, '--json'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] })
  } catch (e) {
    fail(`\`noteflow path\` failed: ${(e.stderr || e.message || '').toString().trim()}`)
  }
  const info = JSON.parse(out)
  if (!info?.dir) fail('`noteflow path` returned no folder')
  return info.dir
}

function frontmatter(raw) {
  const m = /^\uFEFF?---\n([\s\S]*?)\n---\s*$/.exec(lf(raw))
  if (!m) fail('note.md has no frontmatter (is this a v2 note folder?)')
  return yaml.load(m[1]) ?? {}
}

/** note.md without the private keys and without the entries of the hidden sections. */
function publicNoteMd(raw, hiddenIds) {
  const out = []
  let skipping = false
  for (const line of lf(raw).split('\n')) {
    if (PRIVATE_KEYS.some((k) => line.startsWith(`${k}:`))) continue
    const entry = /^ {2}- id: ["']?([^"'\s]+)["']?\s*$/.exec(line)
    if (entry) skipping = hiddenIds.has(entry[1])
    else if (!line.startsWith('    ')) skipping = false
    if (!skipping) out.push(line)
  }
  return out.join('\n')
}

async function existingPosts() {
  const posts = []
  if (!existsSync(POSTS)) return posts
  for (const entry of await readdir(POSTS, { withFileTypes: true })) {
    if (!entry.isDirectory()) continue
    const dir = join(POSTS, entry.name)
    try {
      const meta = JSON.parse(await readFile(join(dir, 'publish.json'), 'utf8'))
      const fm = frontmatter(await readFile(join(dir, 'note.md'), 'utf8'))
      // The published sections: a folder kept by hand (a translation) may list hidden ones in note.md.
      const hidden = new Set(meta.hiddenSections ?? [])
      posts.push({ dir, meta, noteId: String(fm.id), sections: (fm.sections ?? []).map((s) => String(s.id)).filter((id) => !hidden.has(id)) })
    } catch { /* not a post */ }
  }
  return posts
}

/**
 * Relative image sources of a section that resolve to an image file inside the note folder. Anything
 * else (agent.md, the .md of a hidden section, any other file) is never copied, whatever links to it.
 */
function localImages(md, noteDir) {
  const found = []
  for (const m of md.matchAll(IMAGE_RE)) {
    const src = m[1]
    if (/^[a-z][a-z0-9+.-]*:/i.test(src) || src.startsWith('/') || src.startsWith('#')) continue
    let rel
    try { rel = normalize(decodeURI(src)) } catch { continue }
    const abs = resolve(noteDir, rel)
    if (!abs.startsWith(resolve(noteDir) + sep) || !IMAGE_EXT_RE.test(abs) || !existsSync(abs)) continue
    found.push(relative(noteDir, abs))
  }
  return found
}

const opts = parseArgs(process.argv.slice(2))
if (!opts.title && !opts.dir) fail('usage: npm run publish-note -- "<note title>" --group "<group>" --slug <slug> [--lang es] [--description "..."] [--hide/--show "<section>"] [--cta-title/--cta-text/--cta-prompt/--cta-web-prompt "..."] [--translation-of <slug>] [--yes]')

const noteDir = opts.dir ? resolve(opts.dir) : noteDirFromCli(opts.title)
const noteRaw = await readFile(join(noteDir, 'note.md'), 'utf8')
const fm = frontmatter(noteRaw)
if (fm.encryption) fail('the note is encrypted: decrypt it in the app before publishing (an encrypted note is never published)')
if (!Array.isArray(fm.sections) || fm.sections.length === 0) fail('the note has no sections')
const noteId = String(fm.id)

const posts = await existingPosts()
const previous = posts.find((p) => p.noteId === noteId)
const slug = opts.slug ?? previous?.meta.slug
if (!slug) fail('first publication: pass --slug <slug>')
if (!SLUG_RE.test(slug)) fail(`--slug must be lowercase words joined by "-" (got "${slug}")`)
const clash = posts.find((p) => p.meta.slug === slug && p.noteId !== noteId)
if (clash) fail(`the slug "${slug}" is already used by another note (${relative(DOCS, clash.dir)})`)
if (previous && previous.meta.slug !== slug) fail(`this note is already published as "${previous.meta.slug}": unpublish it first (delete that folder) to change its slug`)
const old = previous?.meta ?? {}
const group = opts.group ?? old.group
const lang = opts.lang ?? old.lang ?? 'en'
const description = opts.description ?? old.description
if (!group) fail('first publication: pass --group "<group>" (the sidebar heading it goes under)')
if (!description) fail('first publication: pass --description "..." (the summary for search engines and links)')
if (!LANGS.includes(lang)) fail(`--lang must be one of ${LANGS.join(', ')}`)
// The post this one translates: kept from publish.json; an empty --translation-of removes it.
const translationOf = (opts.translationOf ?? old.translationOf ?? '').trim()
if (translationOf && !SLUG_RE.test(translationOf)) fail(`--translation-of takes the slug of the original post (got "${translationOf}")`)

// Sections to hide: by name or id; --hide adds to the ones hidden before, --show takes one out.
const byKey = (key) => fm.sections.find((s) => String(s.id) === key || String(s.name).trim().toLowerCase() === key.trim().toLowerCase())
const hiddenIds = new Set(old.hiddenSections ?? [])
for (const key of opts.hide) {
  const s = byKey(key)
  if (!s) fail(`--hide: no section "${key}" in the note`)
  hiddenIds.add(String(s.id))
}
for (const key of opts.show) {
  const s = byKey(key)
  if (!s) fail(`--show: no section "${key}" in the note`)
  hiddenIds.delete(String(s.id))
}
const shown = fm.sections.filter((s) => !hiddenIds.has(String(s.id)))
if (shown.length === 0) fail('every section is hidden: nothing to publish')

const { clearAgentMarkersInContent } = await loadAgentTasks()
const files = []
const warnings = []
const publishedNotes = new Map(posts.filter((p) => p.noteId !== noteId).map((p) => [p.noteId, p]))
for (const s of shown) {
  const file = String(s.file)
  if (file.includes('/') || file.includes('\\') || file === 'agent.md' || !file.endsWith('.md')) fail(`unexpected section file "${file}"`)
  let md
  try { md = await readFile(join(noteDir, file), 'utf8') } catch { fail(`section "${s.name}": ${file} is missing`) }
  md = clearAgentMarkersInContent(md)
  files.push({ name: file, content: md, section: s })
  for (const img of localImages(md, noteDir)) {
    if (!files.some((f) => f.name === img)) files.push({ name: img, copyFrom: join(noteDir, img) })
  }
  for (const m of md.matchAll(RELATION_RE)) {
    const [, label, toNote, toSection] = m
    if (toNote === noteId) {
      if (hiddenIds.has(toSection)) warnings.push(`"${s.name}" links to the hidden section "${label}": shown as text`)
    } else if (!publishedNotes.has(toNote)) {
      warnings.push(`"${s.name}" links to "${label}" in a note that is not published: shown as text`)
    } else if (!publishedNotes.get(toNote).sections.includes(toSection)) {
      warnings.push(`"${s.name}" links to "${label}", a section that is not published: shown as text`)
    }
  }
}

// The two language versions of a post, as the build will pair them once this one is written.
const refs = [
  ...posts.filter((p) => p.noteId !== noteId).map((p) => ({ slug: p.meta.slug, lang: p.meta.lang === 'es' ? 'es' : 'en', translationOf: p.meta.translationOf, sections: p.sections })),
  { slug, lang, translationOf: translationOf || undefined, sections: shown.map((s) => String(s.id)) },
]
const pairs = pairTranslations(refs)
const twin = pairs.twins.get(slug)
for (const w of pairs.warnings) if (w.includes(`"${slug}"`)) warnings.push(w)
if (twin && !translationOf) warnings.push(`this post has a translation in the repo, "${twin}" (${relative(join(DOCS, '..'), join(POSTS, twin))}): it is kept by hand, bring it up to date with this republication`)

// Review before writing anything.
const kb = (n) => `${(n / 1024).toFixed(1)} KB`
console.log(`\n${fm.title}  →  /notes/${slug}  (${lang}, group "${group}"${twin && translationOf ? `, translation of "${twin}"` : ''})`)
console.log(`from ${noteDir}\n`)
for (const s of fm.sections) {
  const f = files.find((x) => x.section === s)
  console.log(hiddenIds.has(String(s.id)) ? `  - ${s.name}  (hidden, not copied)` : `  + ${s.name}  ${s.file}  ${kb(Buffer.byteLength(f.content))}`)
}
const images = files.filter((f) => f.copyFrom)
if (images.length) console.log(`  + ${images.length} image(s): ${images.map((f) => f.name).join(', ')}`)
for (const w of warnings) console.warn(`  ! ${w}`)
if (!opts.yes) {
  const rl = createInterface({ input: process.stdin, output: process.stdout })
  const answer = await rl.question('\nPublish these sections? [y/N] ')
  rl.close()
  if (!/^y(es)?$/i.test(answer.trim())) fail('cancelled, nothing written')
}

// Replace the previous copy (publish.json is rewritten below).
const postDir = join(POSTS, slug)
await rm(postDir, { recursive: true, force: true })
await mkdir(postDir, { recursive: true })
await writeFile(join(postDir, 'note.md'), publicNoteMd(noteRaw, hiddenIds))
const check = frontmatter(await readFile(join(postDir, 'note.md'), 'utf8'))
const keptIds = (check.sections ?? []).map((s) => String(s.id))
if (keptIds.join() !== shown.map((s) => String(s.id)).join() || PRIVATE_KEYS.some((k) => k in check)) {
  await rm(postDir, { recursive: true, force: true })
  fail('could not rewrite note.md safely (unexpected frontmatter layout); nothing written')
}
for (const f of files) {
  const to = join(postDir, f.name)
  await mkdir(dirname(to), { recursive: true })
  if (f.copyFrom) await copyFile(f.copyFrom, to)
  else await writeFile(to, f.content)
}
const cta = { ...(old.cta ?? {}) }
for (const [key, flag] of [['title', opts.ctaTitle], ['text', opts.ctaText], ['prompt', opts.ctaPrompt], ['webPrompt', opts.ctaWebPrompt]]) {
  if (flag === undefined) continue
  if (flag.trim()) cta[key] = flag.trim()
  else delete cta[key]
}
if (cta.webPrompt && !cta.webPrompt.includes('{url}')) console.warn('  ! --cta-web-prompt has no {url}: the agent will not get the address of the note')
const meta = {
  slug,
  group,
  lang,
  description,
  date: old.date ?? new Date().toISOString().slice(0, 10),
  ...(hiddenIds.size ? { hiddenSections: [...hiddenIds] } : {}),
  ...(Object.keys(cta).length ? { cta } : {}),
  ...(translationOf ? { translationOf } : {}),
}
await writeFile(join(postDir, 'publish.json'), JSON.stringify(meta, null, 2) + '\n')
console.log(`\nwrote ${relative(join(DOCS, '..'), postDir)} — commit it to publish (pages.yml deploys docs/** on push)`)
