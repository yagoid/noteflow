// OneNote HTML → markdown. The main process (electron/importers/oneNote.ts) hands
// over the <body> of each page of an .mht export with its images already embedded
// as data: URIs. OneNote's markup is Word-style HTML: absolutely sized <div>
// outlines, inline styles instead of <b>/<i>, `<p style="margin:0in">` per line,
// lists nested as <ul><ul>, layout tables, the page title and its date/time
// repeated at the top, and tags (To Do…) drawn as small icons. We normalize that
// into the TipTap-shaped HTML htmlToMarkdown expects (DOMParser → renderer only).
import { htmlToMarkdown } from './markdownHtml'

const BLOCK_TAGS = new Set([
  'p', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'ul', 'ol', 'li', 'table', 'thead', 'tbody', 'tfoot', 'tr',
  'td', 'th', 'div', 'pre', 'blockquote', 'hr', 'section', 'article', 'center', 'dl', 'figure',
  'header', 'footer', 'main', 'nav', 'address',
])
const DROP_TAGS = new Set(['script', 'style', 'noscript', 'meta', 'link', 'xml', 'object', 'embed', 'iframe', 'frame', 'frameset', 'title', 'head'])
const MONO_FONT = /consolas|courier|monaco|menlo|lucida console|lucida sans typewriter|source code|monospace/i
const TODO_ALT = /\b(to ?-?do|tareas? pendientes?|tarea|pendiente|casilla|checkbox|check box|à faire|a faire|aufgabe|zu erledigen|da fare|a fazer)\b/i
const DONE_ALT = /\b(complete[d]?|done|checked|hecho|hecha|completad[ao]|terminad[ao]|marcad[ao]|erledigt|terminé|fait|fatto|concluíd[ao])\b/i
/** Wingdings glyphs OneNote/Word use for check boxes: ¨ o q = empty, þ ý x = ticked/crossed. */
const WINGDINGS_BOX: Record<string, boolean> = { '¨': false, o: false, q: false, 'þ': true, 'ý': true }
const BOX_CHARS: Record<string, boolean> = { '☐': false, '❑': false, '□': false, '☑': true, '☒': true, '✅': true }

const tagOf = (n: Node) => (n.nodeType === Node.ELEMENT_NODE ? (n as Element).tagName.toLowerCase() : '')
const isBlock = (n: Node) => BLOCK_TAGS.has(tagOf(n))
const textOf = (n: Node) => (n.textContent ?? '').replace(/\u00A0/g, ' ').replace(/\s+/g, ' ').trim()

/** A CSS declaration from an inline style attribute (lower-cased), or ''. */
function styleProp(el: Element, prop: string): string {
  const style = el.getAttribute('style')
  if (!style) return ''
  const re = new RegExp(`(?:^|;)\\s*${prop}\\s*:\\s*([^;]*)`, 'i')
  const m = style.match(re)
  return m ? m[1].trim().toLowerCase() : ''
}

function unwrap(el: Element): void {
  el.replaceWith(...Array.from(el.childNodes))
}

function wrapChildren(doc: Document, el: Element, tag: string): void {
  const w = doc.createElement(tag)
  w.append(...Array.from(el.childNodes))
  el.appendChild(w)
}

/** Every element under `root` in document order (a static snapshot). */
const allElements = (root: Element) => Array.from(root.querySelectorAll('*'))

/** Drops comments, non-content elements and VML (`v:*`) shapes. */
function stripNoise(root: Element): void {
  const walk = (node: Node) => {
    for (const child of Array.from(node.childNodes)) {
      if (child.nodeType === Node.COMMENT_NODE) { child.remove(); continue }
      // OneNote wraps its source lines at ~80 columns: a line break in the text is
      // just HTML whitespace (a space), never a real break (those are <br>/<p>).
      if (child.nodeType === Node.TEXT_NODE) {
        if (/\n/.test(child.textContent ?? '')) child.textContent = (child.textContent ?? '').replace(/[ \t\r]*\n\s*/g, ' ')
        continue
      }
      if (child.nodeType !== Node.ELEMENT_NODE) continue
      if (tagOf(child) === 'pre') continue
      const tag = tagOf(child)
      if (DROP_TAGS.has(tag) || tag.startsWith('v:') || tag.startsWith('w:')) { (child as Element).remove(); continue }
      walk(child)
    }
  }
  walk(root)
}

/**
 * A text block's visible text is just a date: short, few words, a 19xx/20xx year
 * and a day number besides it (so a line like `Budget 2024` is not one).
 */
export function isDateLine(text: string): boolean {
  if (text.length > 60 || text.split(/\s+/).length > 7) return false
  const year = text.match(/\b(19|20)\d{2}\b/)
  if (!year) return false
  const rest = text.slice(0, year.index) + ' ' + text.slice(year.index! + 4)
  return /(^|\D)\d{1,2}(\D|$)/.test(rest)
}

export function isTimeLine(text: string): boolean {
  return /^\d{1,2}[:.]\d{2}(?:[:.]\d{2})?\s*(?:[ap]\.?\s?m\.?)?$/i.test(text.trim())
}

const normTitle = (s: string) => s.replace(/\u00A0/g, ' ').replace(/\s+/g, ' ').trim().toLowerCase()

/**
 * OneNote repeats the page title and its creation date/time as the first text
 * blocks of the page: the title is already the note's title and the date its
 * `created`, so drop them.
 */
function stripTitleAndDate(root: Element, title: string): void {
  const blocks = Array.from(root.querySelectorAll('p, h1, h2, h3, h4, h5, h6'))
    .filter((b) => textOf(b).length > 0)
  let i = 0
  if (blocks[0] && title && normTitle(textOf(blocks[0])) === normTitle(title)) {
    blocks[0].remove()
    i = 1
  }
  if (blocks[i] && isDateLine(textOf(blocks[i]))) {
    blocks[i].remove()
    i++
    if (blocks[i] && isTimeLine(textOf(blocks[i]))) blocks[i].remove()
  } else if (i === 1 && blocks[i] && isTimeLine(textOf(blocks[i]))) {
    blocks[i].remove()
  }
}

/** The nearest declared font-family of a node (looking up to `stop`, inclusive). */
function fontOf(node: Node, stop: Element): string {
  let el: Element | null = node.nodeType === Node.ELEMENT_NODE ? node as Element : node.parentElement
  while (el) {
    const ff = styleProp(el, 'font-family') || (tagOf(el) === 'font' ? (el.getAttribute('face') ?? '') : '')
    if (ff) return ff
    if (el === stop) break
    el = el.parentElement
  }
  return ''
}

function isMonoParagraph(p: Element): boolean {
  const walker = p.ownerDocument.createTreeWalker(p, NodeFilter.SHOW_TEXT)
  let any = false
  for (let n = walker.nextNode(); n; n = walker.nextNode()) {
    if (!(n.textContent ?? '').replace(/\u00A0/g, ' ').trim()) continue
    any = true
    if (!MONO_FONT.test(fontOf(n, p))) return false
  }
  return any
}

/** Text of a paragraph with <br> as line breaks (for code blocks). */
function linesOf(p: Element): string {
  let out = ''
  const walk = (n: Node) => {
    for (const c of Array.from(n.childNodes)) {
      if (c.nodeType === Node.TEXT_NODE) out += (c.textContent ?? '').replace(/\u00A0/g, ' ')
      else if (tagOf(c) === 'br') out += '\n'
      else walk(c)
    }
  }
  walk(p)
  return out.replace(/\r?\n$/, '')
}

/** Runs of paragraphs set entirely in a monospace font (OneNote has no code blocks) → <pre><code>. */
function monoParagraphsToCode(doc: Document, root: Element): void {
  const paras: Element[] = Array.from(root.querySelectorAll('p')).filter((p) => !p.closest('li, td, th') && isMonoParagraph(p))
  const done = new Set<Element>()
  for (const p of paras) {
    if (done.has(p)) continue
    const run: Element[] = [p]
    let next = p.nextElementSibling
    while (next && paras.includes(next)) { run.push(next); next = next.nextElementSibling }
    run.forEach((r) => done.add(r))
    const pre = doc.createElement('pre')
    const code = doc.createElement('code')
    code.textContent = run.map(linesOf).join('\n')
    pre.appendChild(code)
    p.replaceWith(pre)
    run.slice(1).forEach((r) => r.remove())
  }
}

/** Inline formatting from `style` (OneNote never writes <b>/<i>) → semantic tags. */
function stylesToMarks(doc: Document, root: Element): void {
  for (const el of allElements(root)) {
    const tag = tagOf(el)
    if (tag === 'strike' || tag === 'del') {
      const s = doc.createElement('s')
      s.append(...Array.from(el.childNodes))
      el.replaceWith(s)
      continue
    }
    if (tag === 'pre' || tag === 'code' || el.closest('pre')) continue
    if (!['span', 'font', 'p', 'li', 'a', 'td', 'th', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'b', 'i', 'u', 'em', 'strong'].includes(tag)) continue
    if (!el.getAttribute('style') && tag !== 'font') continue
    // Wrapping a list item / cell that holds blocks would hide them from htmlToMarkdown.
    if (Array.from(el.children).some(isBlock)) continue
    const weight = styleProp(el, 'font-weight')
    const bold = (weight === 'bold' || weight === 'bolder' || Number(weight) >= 600) && !/^h\d$/.test(tag)
    const italic = styleProp(el, 'font-style') === 'italic'
    const deco = styleProp(el, 'text-decoration') + ' ' + styleProp(el, 'text-decoration-line')
    const underline = deco.includes('underline') && tag !== 'a' && !el.closest('a')
    const strike = deco.includes('line-through')
    const bg = styleProp(el, 'background') || styleProp(el, 'background-color')
    const highlight = !!bg && !/^(white|#fff(fff)?|transparent|none|inherit|initial)$/.test(bg) && !BLOCK_TAGS.has(tag)
    const mono = tag === 'span' || tag === 'font' ? MONO_FONT.test(fontOf(el, el)) : false
    if (mono) { wrapChildren(doc, el, 'code'); continue }
    if (highlight) wrapChildren(doc, el, 'mark')
    if (strike) wrapChildren(doc, el, 's')
    if (underline) wrapChildren(doc, el, 'u')
    if (italic) wrapChildren(doc, el, 'em')
    if (bold) wrapChildren(doc, el, 'strong')
  }
}

/** Small (≤ 24 px) image: a OneNote tag icon, not content. */
function isTagIcon(img: Element): boolean {
  const w = parseFloat(img.getAttribute('width') ?? '')
  const h = parseFloat(img.getAttribute('height') ?? '')
  return Number.isFinite(w) && Number.isFinite(h) && w <= 24 && h <= 24
}

/** First node with visible content inside `block`, in document order. */
function firstContentNode(block: Element): Node | null {
  const walker = block.ownerDocument.createTreeWalker(block, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT)
  for (let n = walker.nextNode(); n; n = walker.nextNode()) {
    if (n.nodeType === Node.TEXT_NODE) {
      if ((n.textContent ?? '').replace(/\u00A0/g, ' ').trim()) return n
    } else if (tagOf(n) === 'img') {
      return n
    }
  }
  return null
}

/** Strips the whitespace a removed check box leaves at the start of a line. */
function trimLeading(block: Element): void {
  const walker = block.ownerDocument.createTreeWalker(block, NodeFilter.SHOW_TEXT)
  for (let n = walker.nextNode(); n; n = walker.nextNode()) {
    const text = (n.textContent ?? '').replace(/^[\s\u00A0]+/, '')
    n.textContent = text
    if (text) return
  }
}

/**
 * Reads (and removes) a check box at the start of a line: a To Do tag icon, a
 * ☐/☑ character or a Wingdings box glyph. null = no check box.
 */
function takeCheckbox(block: Element): boolean | null {
  const first = firstContentNode(block)
  if (!first) return null
  if (first.nodeType === Node.ELEMENT_NODE) {
    const img = first as Element
    // The main process recognized the To Do icon by its bytes (oneNote.ts).
    const known = img.getAttribute('data-onenote-todo')
    if (known) {
      img.remove()
      trimLeading(block)
      return known === 'checked'
    }
    if (!isTagIcon(img)) return null
    const label = `${img.getAttribute('alt') ?? ''} ${img.getAttribute('title') ?? ''}`
    if (!TODO_ALT.test(label) && !DONE_ALT.test(label)) return null
    img.remove()
    trimLeading(block)
    return DONE_ALT.test(label)
  }
  const text = first.textContent ?? ''
  const lead = text.replace(/^[\s\u00A0]+/, '')
  const ch = [...lead][0] ?? ''
  let checked: boolean | undefined
  if (ch in BOX_CHARS) checked = BOX_CHARS[ch]
  else if (ch in WINGDINGS_BOX && /wingdings/i.test(fontOf(first, block))) checked = WINGDINGS_BOX[ch]
  if (checked === undefined) return null
  first.textContent = lead.slice(ch.length)
  trimLeading(block)
  return checked
}

/** OneNote To Do tags (and box glyphs) → TipTap task items; other tag icons dropped. */
function tagsToTasks(doc: Document, root: Element): void {
  for (const li of Array.from(root.querySelectorAll('li'))) {
    const checked = takeCheckbox(li)
    if (checked === null) continue
    li.setAttribute('data-type', 'taskItem')
    li.setAttribute('data-checked', String(checked))
  }
  for (const p of Array.from(root.querySelectorAll('p'))) {
    if (p.closest('li, td, th')) continue
    const checked = takeCheckbox(p)
    if (checked === null) continue
    const prev = p.previousElementSibling
    let ul: Element
    if (prev && tagOf(prev) === 'ul' && prev.getAttribute('data-type') === 'taskList') {
      ul = prev
    } else {
      ul = doc.createElement('ul')
      ul.setAttribute('data-type', 'taskList')
      p.before(ul)
    }
    const li = doc.createElement('li')
    li.setAttribute('data-type', 'taskItem')
    li.setAttribute('data-checked', String(checked))
    li.appendChild(p)
    ul.appendChild(li)
  }
  // Any other tag icon (Important, Question…) carries no text worth keeping.
  for (const img of Array.from(root.querySelectorAll('img'))) {
    if (!isTagIcon(img)) continue
    const block = img.closest('p, li, h1, h2, h3, h4, h5, h6, td, th')
    const leading = !!block && firstContentNode(block) === img
    img.remove()
    if (leading) trimLeading(block!)
  }
}

/** Keeps embedded (data:) and web images; drops anything that didn't resolve. */
function cleanImages(root: Element): void {
  for (const img of Array.from(root.querySelectorAll('img'))) {
    const src = img.getAttribute('src') ?? ''
    if (!/^(data:image\/|https?:)/i.test(src)) { img.remove(); continue }
    const w = img.getAttribute('width')
    for (const a of Array.from(img.attributes)) {
      if (a.name !== 'src' && a.name !== 'alt') img.removeAttribute(a.name)
    }
    if (w && /^\d+$/.test(w)) img.setAttribute('width', w)
  }
}

/**
 * OneNote indents with lists: an outline's content sits in a `<ul>` whose
 * children are h1/p/div/lists but no `<li>`. Those are not lists → unwrapped.
 */
function unwrapIndentLists(root: Element): void {
  for (const list of Array.from(root.querySelectorAll('ul, ol')).reverse()) {
    if (!Array.from(list.children).some((c) => tagOf(c) === 'li')) unwrap(list)
  }
}

/** Word-style `<ul><ul>…` (a list directly inside a list) → nested inside the previous item. */
function fixNestedLists(doc: Document, root: Element): void {
  for (const list of Array.from(root.querySelectorAll('ul, ol'))) {
    const parent = list.parentElement
    if (!parent || (tagOf(parent) !== 'ul' && tagOf(parent) !== 'ol')) continue
    const prev = list.previousElementSibling
    if (prev && tagOf(prev) === 'li') {
      prev.appendChild(list)
    } else {
      const li = doc.createElement('li')
      list.before(li)
      li.appendChild(list)
    }
  }
}

/** Headings past h3 (htmlToMarkdown writes h1–h3) → h3. */
function clampHeadings(doc: Document, root: Element): void {
  for (const h of Array.from(root.querySelectorAll('h4, h5, h6'))) {
    const h3 = doc.createElement('h3')
    h3.append(...Array.from(h.childNodes))
    h.replaceWith(h3)
  }
}

/**
 * Layout tables (one cell, or holding another table) → their cells' content.
 * Real tables: the first row becomes the header (markdown tables need one).
 */
function normalizeTables(doc: Document, root: Element): void {
  for (const table of Array.from(root.querySelectorAll('table'))) {
    if (!table.isConnected) continue
    const cells = Array.from(table.querySelectorAll('td, th')).filter((c) => c.closest('table') === table)
    if (cells.length <= 1 || table.querySelector('table')) {
      const box = doc.createElement('div')
      for (const c of cells) {
        const d = doc.createElement('div')
        d.append(...Array.from(c.childNodes))
        box.appendChild(d)
      }
      table.replaceWith(box)
    }
  }
  for (const table of Array.from(root.querySelectorAll('table'))) {
    const first = table.querySelector('tr')
    if (!first || Array.from(first.children).some((c) => tagOf(c) === 'th')) continue
    for (const td of Array.from(first.children)) {
      if (tagOf(td) !== 'td') continue
      const th = doc.createElement('th')
      th.append(...Array.from(td.childNodes))
      td.replaceWith(th)
    }
    // A header is bold already: OneNote users bold that row by hand.
    for (const b of Array.from(table.querySelectorAll('th strong, th b'))) unwrap(b)
    // An empty cell is `<p>&nbsp;</p>` in OneNote: written as is, the markdown cell
    // would hold a non-breaking space instead of being empty.
    for (const cell of Array.from(table.querySelectorAll('td, th'))) {
      if (!textOf(cell) && !cell.querySelector('img')) cell.replaceChildren()
    }
  }
}

/**
 * Moves loose inline content (text, <span>, <img>…) of a block container into
 * <p>s: htmlToMarkdown only reads text inside textblocks.
 */
function wrapLooseInline(doc: Document, el: Element): void {
  let run: ChildNode[] = []
  const flush = (before: ChildNode | null) => {
    const meaningful = run.some((n) => tagOf(n) === 'img' || (tagOf(n) !== 'br' && textOf(n).length > 0) ||
      (n.nodeType === Node.ELEMENT_NODE && (n as Element).querySelector('img')))
    if (meaningful) {
      while (run.length && !textOf(run[0]) && tagOf(run[0]) !== 'img' && !(run[0] as Element).querySelector?.('img')) run.shift()?.remove()
      const p = doc.createElement('p')
      p.append(...run)
      el.insertBefore(p, before)
    } else {
      run.forEach((n) => n.remove())
    }
    run = []
  }
  for (const child of Array.from(el.childNodes)) {
    if (isBlock(child)) flush(child)
    else run.push(child)
  }
  flush(null)
}

function wrapAllLooseInline(doc: Document, root: Element): void {
  wrapLooseInline(doc, root)
  for (const el of allElements(root)) {
    const tag = tagOf(el)
    if (tag === 'td' || tag === 'th') {
      if (Array.from(el.childNodes).some(isBlock)) wrapLooseInline(doc, el)
    } else if (tag === 'li' || tag === 'blockquote' || (isBlock(el) && !['p', 'h1', 'h2', 'h3', 'pre', 'ul', 'ol', 'table', 'thead', 'tbody', 'tfoot', 'tr', 'hr'].includes(tag))) {
      wrapLooseInline(doc, el)
    }
  }
}

/** Empty paragraphs (OneNote's blank lines), `<a>` without href, trailing <br>s, empty containers. */
function tidy(root: Element): void {
  for (const a of Array.from(root.querySelectorAll('a'))) {
    if (!a.getAttribute('href')) unwrap(a)
  }
  for (const p of Array.from(root.querySelectorAll('p'))) {
    while (p.lastChild && (tagOf(p.lastChild) === 'br' || (p.lastChild.nodeType === Node.TEXT_NODE && !textOf(p.lastChild)))) {
      p.lastChild.remove()
    }
    if (!textOf(p) && !p.querySelector('img')) p.remove()
  }
  for (const li of Array.from(root.querySelectorAll('li')).reverse()) {
    if (!textOf(li) && !li.querySelector('img')) li.remove()
  }
  for (const list of Array.from(root.querySelectorAll('ul, ol')).reverse()) {
    if (!list.querySelector('li')) list.remove()
  }
  for (const el of allElements(root).reverse()) {
    const tag = tagOf(el)
    if ((tag === 'div' || tag === 'span') && !textOf(el) && !el.querySelector('img, hr, table, pre')) el.remove()
  }
}

/** Normalized (TipTap-shaped) HTML of a OneNote page body. `title`: the page title, dropped from the body. */
export function normalizeOneNoteHtml(bodyHtml: string, title = ''): string {
  const doc = new DOMParser().parseFromString(`<body>${bodyHtml}</body>`, 'text/html')
  const root = doc.body
  stripNoise(root)
  stripTitleAndDate(root, title)
  unwrapIndentLists(root)
  monoParagraphsToCode(doc, root)
  tagsToTasks(doc, root)
  cleanImages(root)
  stylesToMarks(doc, root)
  fixNestedLists(doc, root)
  clampHeadings(doc, root)
  normalizeTables(doc, root)
  wrapAllLooseInline(doc, root)
  tidy(root)
  return root.innerHTML
}

/** Converts a OneNote page body to markdown (content only, no title or date). */
export function oneNoteBodyToMarkdown(bodyHtml: string, title = ''): string {
  return htmlToMarkdown(normalizeOneNoteHtml(bodyHtml, title)).trim()
}
