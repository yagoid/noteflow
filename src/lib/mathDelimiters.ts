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

/** `text` with its TeX in NoteFlow's delimiters; the very same string when it has none. */
export function dollarsFromTexDelimiters(text: string): string {
  if (!text.includes('\\(') && !text.includes('\\[')) return text
  const bodies = [...text.matchAll(PIECES_RE)].map((m) => m[3] ?? m[4]).filter((b) => b !== undefined)
  if (!bodies.some(isTex)) return text
  return text.replace(PIECES_RE, (piece: string, _fence, _ticks, display: string | undefined, inline: string | undefined, at: number) => {
    const body = display ?? inline
    if (body === undefined || !body.trim() || !(isTex(body) || isPlainMath(body.trim()))) return piece
    const before = text.slice(text.lastIndexOf('\n', at - 1) + 1, at)
    const end = text.indexOf('\n', at + piece.length)
    const after = text.slice(at + piece.length, end === -1 ? undefined : end)
    if (inline !== undefined) return writeMathSpan({ tex: inline.trim(), delim: '$' }, before.slice(-1), after)
    // Alone on its lines, a block: its indentation stays, as the fence form is read with it.
    if (!before.trim() && !after.trim()) {
      return body.includes('\n') ? `$$\n${body.replace(/^[ \t]*\n/, '').replace(/\s+$/, '')}\n${before}$$` : `$$${body}$$`
    }
    return writeMathSpan({ tex: body.trim(), delim: '$$' }, before.slice(-1), after)
  })
}
