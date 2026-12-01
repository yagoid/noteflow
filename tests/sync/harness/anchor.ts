// note.md as a device that edits it writes it (the renderer and the phone parse
// the YAML and dump the whole file again: src/lib/noteUtils.ts).
import yaml from 'js-yaml'
import { splitFrontmatter } from '../../../electron/noteFormat'

export interface AnchorSection {
  id: string
  name: string
  file?: string
  [key: string]: unknown
}

export interface AnchorData {
  id?: string
  title?: string
  sections?: AnchorSection[]
  archived?: boolean
  favorited?: boolean
  group?: string
  encryption?: { ciphertext: string; [key: string]: unknown }
  [key: string]: unknown
}

/** Dates stay the text they are. */
export function readAnchor(text: string | null | undefined): AnchorData | null {
  if (typeof text !== 'string') return null
  try {
    const data = yaml.load(splitFrontmatter(text).frontmatter, { schema: yaml.CORE_SCHEMA })
    return data && typeof data === 'object' && !Array.isArray(data) ? (data as AnchorData) : null
  } catch {
    return null
  }
}

export function dumpAnchor(data: AnchorData): string {
  return `---\n${yaml.dump(data, { lineWidth: -1, quotingType: '"' })}---\n`
}

export function editAnchor(text: string, fn: (data: AnchorData) => void): string {
  const data = readAnchor(text)
  if (!data) return text
  fn(data)
  return dumpAnchor(data)
}

/** A change of one field: a false flag / an empty group is an absent key, as the app writes it. */
export function setField(data: AnchorData, field: 'title' | 'archived' | 'favorited' | 'group', value: string | boolean): void {
  if (value === false || value === '') delete data[field]
  else (data as Record<string, unknown>)[field] = value
}

export const fileOf = (s: AnchorSection): string => s.file ?? `${s.id}.md`

/** Section files a note.md lists (null: unreadable or encrypted). */
export function listedFiles(text: string | null | undefined): string[] | null {
  const data = readAnchor(text)
  if (!data || data.encryption) return null
  return (data.sections ?? []).map(fileOf)
}

/** The "ciphertext" of the harness: readable, so that the checks see what is inside. */
export function encryptedAnchor(text: string, sections: Array<{ id: string; name: string; content: string }>, nowIso: string): string {
  const data = readAnchor(text) as AnchorData
  const { sections: _gone, ...rest } = data
  void _gone
  return dumpAnchor({
    ...rest,
    updated: nowIso,
    encryption: { alg: 'aes-256-gcm+pbkdf2', salt: 'c2FsdA', iv: 'aXY', ciphertext: Buffer.from(JSON.stringify(sections)).toString('base64url') },
  })
}

/** What an encrypted note.md holds ('' when it is not one). */
export function cipherText(text: string): string {
  const enc = readAnchor(text)?.encryption
  return enc ? Buffer.from(String(enc.ciphertext), 'base64url').toString('utf-8') : ''
}
