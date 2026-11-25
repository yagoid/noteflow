// Three-way merge of a root metadata JSON (groups.json, folders.json,
// templates.json, snippets.json, note-order.json, section-colors.json,
// ui-settings.json) edited on two devices. Pure, no imports: the only source —
// cli/noteflow.js carries it transpiled (scripts/gen-cli-section-merge.cjs).

type Json = null | boolean | number | string | Json[] | { [key: string]: Json }
type Obj = { [key: string]: Json }
type Entry = Obj & { id: string }

function parse(text: string | null): Json | undefined {
  if (text === null) return undefined
  try {
    return JSON.parse(text) as Json
  } catch {
    return undefined
  }
}

const isObj = (v: Json | undefined): v is Obj => !!v && typeof v === 'object' && !Array.isArray(v)
const isEntries = (v: Json | undefined): v is Entry[] => Array.isArray(v) && v.every((x) => isObj(x) && typeof x.id === 'string')
const isNames = (v: Json | undefined): v is string[] => Array.isArray(v) && v.every((x) => typeof x === 'string')

/** Comparable text of a value, whatever the order of its keys. */
function text(v: Json | undefined): string {
  if (v === undefined) return ''
  if (Array.isArray(v)) return `[${v.map(text).join(',')}]`
  if (isObj(v)) return `{${Object.keys(v).sort().map((k) => `${JSON.stringify(k)}:${text(v[k])}`).join(',')}}`
  return JSON.stringify(v)
}

/** One value of both sides against the base; a real clash goes to the remote. `undefined` = not there. */
function mergeValue(b: Json | undefined, l: Json | undefined, r: Json | undefined): Json | undefined {
  if (text(l) === text(r) || text(l) === text(b)) return r
  if (text(r) === text(b)) return l
  if (isObj(l) && isObj(r)) return mergeObjects(isObj(b) ? b : {}, l, r)
  if (isNames(l) && isNames(r)) return mergeNames(isNames(b) ? b : [], l, r)
  return r === undefined ? l : r // an edit beats a removal
}

function mergeObjects(b: Obj, l: Obj, r: Obj): Obj {
  const out: Obj = {}
  for (const key of [...Object.keys(r), ...Object.keys(l).filter((k) => !(k in r))]) {
    const v = mergeValue(b[key], l[key], r[key])
    if (v !== undefined) Object.defineProperty(out, key, { value: v, enumerable: true, configurable: true, writable: true })
  }
  return out
}

/** Names that stay: in both, or added by one. Order: the only side that moved them, else the remote's; additions after what they follow. */
function mergeNames(b: string[], l: string[], r: string[]): string[] {
  const stays = (x: string) => (b.includes(x) ? l.includes(x) && r.includes(x) : true)
  const common = b.filter((x) => l.includes(x) && r.includes(x))
  const moved = (side: string[]) => side.filter((x) => common.includes(x)).some((x, i) => x !== common[i])
  const [first, second] = moved(l) && !moved(r) ? [l, r] : [r, l]
  const out = [...new Set(first)].filter(stays)
  second.forEach((x, i) => {
    if (!stays(x) || out.includes(x)) return
    let at = 0
    for (let j = i - 1; j >= 0; j--) {
      const k = out.indexOf(second[j])
      if (k >= 0) { at = k + 1; break }
    }
    while (at < out.length && !second.includes(out[at]) && !b.includes(out[at])) at++
    out.splice(at, 0, x)
  })
  return out
}

function mergeEntries(b: Entry[], l: Entry[], r: Entry[]): Entry[] {
  const of = (list: Entry[], id: string) => list.find((x) => x.id === id)
  const merged = new Map<string, Entry>()
  for (const { id } of [...r, ...l]) {
    const v = mergeValue(of(b, id), of(l, id), of(r, id))
    if (v !== undefined) merged.set(id, v as Entry)
  }
  const ids = (list: Entry[]) => list.map((x) => x.id)
  const order = mergeNames(ids(b), ids(l), ids(r))
  // An entry removed on one side and edited on the other stays, at the end.
  for (const id of merged.keys()) if (!order.includes(id)) order.push(id)
  return order.filter((id) => merged.has(id)).map((id) => merged.get(id) as Entry)
}

/**
 * The file both sides should end with — exactly one of the two texts when it says
 * the same — or null when they can't be merged (not JSON, another shape).
 */
export function mergeMetadata(base: string, local: string, remote: string): string | null {
  const [b, l, r] = [parse(base), parse(local), parse(remote)]
  const merged = isEntries(l) && isEntries(r) && isEntries(b) ? mergeEntries(b, l, r)
    : isObj(l) && isObj(r) && isObj(b) ? mergeObjects(b, l, r)
    : null
  if (merged === null) return null
  const says = text(merged as Json)
  if (says === text(r)) return remote
  return says === text(l) ? local : JSON.stringify(merged, null, 2)
}
