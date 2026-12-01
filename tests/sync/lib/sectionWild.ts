// Seeded sections of ANY lines in any order — half markers, open fences, boards cut
// short, ids repeated — and two edited copies: nothing a person writes, everything a
// merge must survive. The words b1, l1, r1… are unique: what must not be lost.
import { mulberry32, ROBOT, WARN } from './sectionModel'

export interface Wild {
  /** null: its content is unknown. */
  base: string | null
  local: string
  remote: string
}

export function genWild(seed: number): Wild {
  const next = mulberry32(seed)
  const int = (n: number) => Math.floor(next() * n)
  let word = 0
  const line = (tag: string): string => {
    const w = () => `${tag}${word++}`
    return [
      `- [ ] ${w()}`, '- [x] same', '- [ ] ', '- ', '-', `  - [ ] ${w()} ${ROBOT}aaaa${int(5)}:running`, `- [ ] ${w()} ${ROBOT}aaaa${int(5)}:done`,
      `1. ${w()}`, `2. ${w()}`, `007. ${w()}`, `> ${WARN}️ Sync conflict — version already synced:`, `> ${WARN}️ Sync conflict (2026-11-20 10:00) — version from B:`,
      `> ${WARN}️ End of sync conflict`, `> ${WARN}️ Fin del conflicto de sincronización`, `>${WARN} odd`, '', '  ', '```', '```js', '~~~',
      `| ${w()} | ${w()} |`, '| --- | --- |', `## ${w()}`, w(), `${w()} ${w()}`, '<!-- kanban -->', '<!-- /kanban -->', '<!-- drawing -->', '<!-- /drawing -->',
      `{"id":"a","x":${int(9)}}`, '---', `> quote ${w()}`, `\ttab ${w()}`, `- [ ] [x](y) ${w()}`, `* [X] ${w()}`, '\r', `- [ ] ${ROBOT}aaaa1:queued`, `- [ ] trailing ${w()}   `, `$& $1 ${w()}`,
      `> ${WARN}️ Ojo ${w()}`, `> ${WARN}️ Sync conflict ${w()}`, `> ${WARN}️ Sync conflict — version already synced: ${w()}`, `> ${WARN}️ Versión ya sincronizada: ${w()}`, `> ${WARN}️ End of sync conflict ${w()}`, `- [ ] ${w()} 📅2026-12-0${1 + int(9)}`,
    ][int(45)]
  }
  const base = Array.from({ length: int(14) }, () => line('b'))
  const edit = (tag: string): string[] => {
    const out = [...base]
    const times = 1 + int(5)
    for (let k = 0; k < times; k++) {
      const at = int(out.length + 1)
      const what = int(4)
      if (what === 0) out.splice(at, 0, line(tag))
      else if (what === 1) out.splice(at, 1)
      else if (what === 2) {
        const [moved] = out.splice(at, 1)
        if (moved !== undefined) out.splice(int(out.length + 1), 0, moved)
      } else if (at < out.length) out[at] = line(tag)
    }
    return out
  }
  const eol = int(6) ? '\n' : '\r\n'
  const local = edit('l').join(eol)
  const remote = edit('r').join('\n')
  return { base: int(5) ? base.join('\n') : null, local, remote }
}

/** The unique words of a text. */
export const wildWords = (text: string): Set<string> => new Set(text.match(/\b[blr]\d+\b/g) ?? [])
