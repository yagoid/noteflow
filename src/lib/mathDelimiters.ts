// `\(…\)` and `\[…\]`, the delimiters most LLMs write TeX with, as `$…$` and `$$…$$`.
// Not read from a note (an escaped `\[` is a bracket there): only applied to text
// pasted into the editor and, on screen, to the answers of the AI chat.
//
// The same characters are a regular expression's (`\(foo\|bar\)`, `\[\w+\]`) or an
// escaped link, so a pair only counts when what it holds is clearly TeX.

import { writeMathSpan } from './mathMarkdown'

// Commands no regular expression spells (`\bar` and `\bfoo` would start with `\b`).
const TEX_COMMANDS = [
  'frac', 'dfrac', 'tfrac', 'sqrt', 'sum', 'prod', 'int', 'iint', 'oint', 'lim', 'infty', 'partial', 'nabla', 'left', 'right',
  'alpha', 'gamma', 'delta', 'epsilon', 'varepsilon', 'zeta', 'theta', 'kappa', 'lambda', 'mu', 'rho', 'sigma', 'tau', 'phi', 'varphi',
  'chi', 'psi', 'omega', 'pi', 'Gamma', 'Delta', 'Theta', 'Lambda', 'Sigma', 'Phi', 'Psi', 'Omega', 'cdot', 'cdots', 'ldots', 'dots',
  'leq', 'geq', 'neq', 'approx', 'equiv', 'propto', 'pm', 'mp', 'rightarrow', 'Rightarrow', 'leftrightarrow', 'implies', 'iff', 'mapsto',
  'in', 'notin', 'subset', 'subseteq', 'cup', 'cap', 'forall', 'exists', 'mathbb', 'mathbf', 'mathrm', 'mathcal', 'operatorname',
  'overline', 'underline', 'vec', 'hat', 'tilde', 'binom', 'begin', 'end', 'quad', 'qquad', 'ln', 'log', 'cos', 'angle', 'circ', 'ce',
]
const TEX_SIGNAL_RE = new RegExp(
  `\\\\(?:${TEX_COMMANDS.join('|')})(?![a-zA-Z])|[\\p{L}\\p{N})}\\]]\\^[\\p{L}\\p{N}{\\\\-]|[\\p{L})}]_\\{`, 'u')

const isTex = (s: string) => TEX_SIGNAL_RE.test(s)
/** A variable, an equation without commands (`x`, `f(x) = 0`): TeX when the text around it has some. */
const isPlainMath = (s: string) => s.length <= 60 && !/[\\`$[\]|]/.test(s)

// Code first (a fence, a code span): skipped whole. Then a display pair, which may take
// several lines but no blank one, and an inline pair, on its line.
const PIECES_RE = /^[ \t]*(`{3,}|~{3,})[^\n]*\n[\s\S]*?(?:^[ \t]*\1[ \t]*$|$(?![\s\S]))|(`+)(?!`)[^\n]*?[^`\n]\2(?!`)|(?<!\\)\\\[((?:(?!\n[ \t]*\n|\\\])[\s\S])+)\\\]|(?<!\\)\\\(((?:(?!\\\))[^\n])+)\\\)/gm

/** A piece [from, to) of a text with TeX in other delimiters, and that TeX in NoteFlow's. */
export interface TexDelimiterEdit { from: number; to: number; text: string }

/**
 * The pieces of `text` with TeX in other delimiters, in order. `texAround`: what came with
 * it has a pair that is clearly TeX (a paste whose text is split in nodes, each read alone).
 */
export function texDelimiterEdits(text: string, texAround = false): TexDelimiterEdit[] {
  if (!text.includes('\\(') && !text.includes('\\[')) return []
  const pieces = [...text.matchAll(PIECES_RE)]
  if (!texAround && !pieces.some((m) => isTex(m[3] ?? m[4] ?? ''))) return []
  const edits: TexDelimiterEdit[] = []
  for (const { 0: piece, 3: display, 4: inline, index: at } of pieces) {
    const body = display ?? inline
    if (body === undefined || !body.trim() || !(isTex(body) || isPlainMath(body.trim()))) continue
    const before = text.slice(text.lastIndexOf('\n', at - 1) + 1, at)
    const end = text.indexOf('\n', at + piece.length)
    const after = text.slice(at + piece.length, end === -1 ? undefined : end)
    const edit = (dollars: string) => edits.push({ from: at, to: at + piece.length, text: dollars })
    if (inline !== undefined) edit(writeMathSpan({ tex: inline.trim(), delim: '$' }, before.slice(-1), after))
    // Alone on its lines, a block: its indentation stays, as the fence form is read with it.
    else if (!before.trim() && !after.trim()) {
      edit(body.includes('\n') ? `$$\n${body.replace(/^[ \t]*\n/, '').replace(/\s+$/, '')}\n${before}$$` : `$$${body}$$`)
    } else edit(writeMathSpan({ tex: body.trim(), delim: '$$' }, before.slice(-1), after))
  }
  return edits
}

/** `text` with its TeX in NoteFlow's delimiters; the very same string when it has none. */
export function dollarsFromTexDelimiters(text: string): string {
  let out = ''
  let at = 0
  for (const edit of texDelimiterEdits(text)) {
    out += text.slice(at, edit.from) + edit.text
    at = edit.to
  }
  return at ? out + text.slice(at) : text
}
