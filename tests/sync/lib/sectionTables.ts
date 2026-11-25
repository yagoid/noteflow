// Seeded tables and two edited copies, one or both with other columns. A value names the
// column and the row it was written in (`c2r1v7`): wherever it ends, it must be under that
// column, by any of the names the column has had, and next to the values of that row.
// Some tables have one column, or columns with no name or the same one.
import { mulberry32 } from './sectionModel'

interface Table {
  cols: { id: string; name: string }[]
  /** By column id; '' is the row's own id. */
  rows: Record<string, string>[]
}

export interface TableCase {
  base: string
  local: string
  remote: string
  /** The names of each column, by its id. */
  names: Map<string, Set<string>>
}

const VALUE = /\b[a-z]+\d+r\d+v\d+\b/g

const textOf = (t: Table): string => [
  `| ${t.cols.map((c) => c.name).join(' | ')} |`,
  `| ${t.cols.map(() => '---').join(' | ')} |`,
  ...t.rows.map((row) => `| ${t.cols.map((c) => row[c.id] ?? '').join(' | ')} |`),
].join('\n')

export function genTable(seed: number): TableCase {
  const next = mulberry32(seed)
  const int = (n: number) => Math.floor(next() * n)
  let count = 0
  let rows = 0
  const value = (id: string, row: string) => `${id}r${row}v${count++}`
  const rowOf = (t: Table) => {
    const own = String(rows++)
    return { '': own, ...Object.fromEntries(t.cols.map((c) => [c.id, value(c.id, own)])) }
  }
  // 0: one column; 1: no names; 2: one name for all; else each its own.
  const kind = int(8)
  const name = (i: number) => (kind === 1 ? '' : kind === 2 ? 'H' : `H${i}`)
  const base: Table = { cols: Array.from({ length: kind === 0 ? 1 : 2 + int(3) }, (_, i) => ({ id: `c${i}`, name: name(i) })), rows: [] }
  for (let n = 1 + int(4); n > 0; n--) base.rows.push(rowOf(base))
  const editColumns = (t: Table, tag: string) => {
    const what = int(4)
    if (what === 0) {
      const c = { id: `${tag}n${count}`, name: `N${tag}${count++}` }
      t.cols.splice(int(t.cols.length + 1), 0, c)
      for (const row of t.rows) row[c.id] = int(2) ? value(c.id, row['']) : ''
    } else if (what === 1 && t.cols.length > 1) t.cols.splice(int(t.cols.length), 1)
    else if (what === 2) {
      const [c] = t.cols.splice(int(t.cols.length), 1)
      t.cols.splice(int(t.cols.length + 1), 0, c)
    } else t.cols[int(t.cols.length)].name = `R${tag}${count++}`
  }
  const editRows = (t: Table) => {
    const what = int(4)
    if (what === 0) t.rows.splice(int(t.rows.length + 1), 0, rowOf(t))
    else if (t.rows.length === 0) return
    else if (what === 1) t.rows.splice(int(t.rows.length), 1)
    else if (what === 2) {
      const [row] = t.rows.splice(int(t.rows.length), 1)
      t.rows.splice(int(t.rows.length + 1), 0, row)
    } else {
      const c = t.cols[int(t.cols.length)]
      const row = t.rows[int(t.rows.length)]
      row[c.id] = value(c.id, row[''])
    }
  }
  const clone = (): Table => JSON.parse(JSON.stringify(base))
  const [local, remote] = [clone(), clone()]
  // 0: the local side changes the columns; 1: none does; 2: both may.
  const mode = int(3)
  for (let n = 1 + int(2); n > 0; n--) {
    if (mode !== 1 && int(3) > 0) editColumns(local, 'l')
    else editRows(local)
  }
  for (let n = 1 + int(3); n > 0; n--) {
    if (mode === 2 && int(3) === 0) editColumns(remote, 'r')
    else editRows(remote)
  }
  const names = new Map<string, Set<string>>()
  for (const t of [base, local, remote]) for (const c of t.cols) names.set(c.id, new Set([...(names.get(c.id) ?? []), c.name]))
  return { base: textOf(base), local: textOf(local), remote: textOf(remote), names }
}

export const valuesIn = (text: string): string[] => text.match(VALUE) ?? []

/** Whether some value of `text` is under a column that never had the name it is under, or with the values of another column or row. */
export function misplaced(t: TableCase, text: string): boolean {
  let head: string[] = []
  let columns: Array<string | undefined> = []
  // Columns whose names tell nothing, on a side with no value of the base left: nothing tells which is which.
  const blind = [t.local, t.remote].filter((s) => !valuesIn(t.base).some((v) => s.includes(v))).flatMap((s) => s.split('\n'))
  for (const line of text.split(/\r?\n/)) {
    if (!line.startsWith('|')) {
      head = []
      columns = []
      continue
    }
    const cells = line.split('|').slice(1, -1).map((c) => c.trim())
    if (head.length === 0) head = cells
    else {
      const at = cells.map((v) => /^([a-z]+\d+)r(\d+)v\d+$/.exec(v))
      if (new Set(at.flatMap((m) => (m ? [m[2]] : []))).size > 1) return true
      if (new Set(head).size < head.length && blind.includes(line)) continue
      for (const [i, m] of at.entries()) {
        if (!m) continue
        if (!t.names.get(m[1])?.has(head[i]) || (columns[i] ?? m[1]) !== m[1]) return true
        columns[i] = m[1]
      }
    }
  }
  return false
}
