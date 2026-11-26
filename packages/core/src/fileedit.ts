// Small, format-aware edits for other apps' config files. Every edit touches only what llmgw owns and
// keeps the rest of the file (comments and formatting included) as it was.
import { applyEdits, modify, parse as parseJsonc, type ParseError } from 'jsonc-parser'
import { isMap, isSeq, parseDocument } from 'yaml'

const JSON_FORMAT = { formattingOptions: { insertSpaces: true, tabSize: 2, eol: '\n' } }

/** Parse JSON or JSONC (comments, trailing commas). Throws on anything else. */
export function readJsonc(text: string | null, file = 'file'): Record<string, any> {
  const src = (text ?? '').replace(/^﻿/, '')
  if (!src.trim()) return {}
  const errors: ParseError[] = []
  const data = parseJsonc(src, errors, { allowTrailingComma: true })
  if (errors.length || typeof data !== 'object' || data === null || Array.isArray(data)) {
    throw new Error(`${file} is not valid JSON, so it was left untouched`)
  }
  return data
}

/** Set (or with undefined, remove) one value by path, keeping comments and formatting. */
export function jsonSet(text: string | null, path: (string | number)[], value: unknown): string {
  let src = (text ?? '').replace(/^﻿/, '')
  if (!src.trim()) src = '{}'
  const edits = modify(src, path, value, JSON_FORMAT)
  let out = applyEdits(src, edits)
  // Removing the last key of an object llmgw created leaves `{}` behind: drop those empty parents too.
  if (value === undefined) {
    for (let n = path.length - 1; n > 0; n--) {
      const parent = path.slice(0, n)
      const v = jsonGet(out, parent)
      if (!v || typeof v !== 'object' || Array.isArray(v) || Object.keys(v).length) break
      out = applyEdits(out, modify(out, parent, undefined, JSON_FORMAT))
    }
  }
  if (!out.endsWith('\n')) out += '\n'
  return out
}

export function jsonGet(text: string | null, path: (string | number)[]): unknown {
  let cur: any = readJsonc(text)
  for (const k of path) {
    if (cur === null || typeof cur !== 'object') return undefined
    cur = cur[k as any]
  }
  return cur
}

// ---------- line-based formats (TOML, flat YAML, .env, shell rc) ----------

export const MARK_BEGIN = '>>> llmgw managed: edit in LLM Gateway Switcher'
export const MARK_END = '<<< llmgw managed'
export const MARK_REPLACED = 'llmgw replaced: '

/**
 * Remove every llmgw block and bring back the lines llmgw commented out. Leaves anything else as is.
 * Blocks are delimited by `<c> >>> llmgw managed…` / `<c> <<< llmgw managed` lines.
 */
export function stripManaged(text: string | null, comment = '#'): string {
  const lines = (text ?? '').replace(/^﻿/, '').split(/\r?\n/)
  const out: string[] = []
  let inBlock = false
  let skipBlank = false
  for (const line of lines) {
    const t = line.trim()
    // A block takes the blank line that withBlocks() put next to it.
    if (t === `${comment} ${MARK_BEGIN}`) { inBlock = true; if (out.at(-1) === '') out.pop(); continue }
    if (t === `${comment} ${MARK_END}`) { inBlock = false; skipBlank = true; continue }
    if (inBlock) continue
    if (skipBlank) { skipBlank = false; if (t === '') continue }
    if (t.startsWith(`${comment} ${MARK_REPLACED}`)) { out.push(line.replace(`${comment} ${MARK_REPLACED}`, '')); continue }
    out.push(line)
  }
  while (out.length && out[out.length - 1] === '') out.pop()
  return out.length ? `${out.join('\n')}\n` : ''
}

export function block(lines: string[], comment = '#'): string {
  return [`${comment} ${MARK_BEGIN}`, ...lines, `${comment} ${MARK_END}`].join('\n')
}

/**
 * Comment out existing lines that set one of `keys` (so llmgw's own lines win and the originals come back
 * on reset). `topOnly` stops at the first TOML table header, for top-level TOML keys.
 */
export function commentOutKeys(text: string, keys: string[], opts: { comment?: string; sep?: string; topOnly?: boolean } = {}): string {
  const comment = opts.comment ?? '#'
  const sep = opts.sep ?? '='
  const lines = text.split('\n')
  let inTables = false
  return lines
    .map((line) => {
      if (opts.topOnly && /^\s*\[/.test(line)) inTables = true
      if (inTables) return line
      const m = line.match(new RegExp(`^(\\s*)([A-Za-z0-9_.\\-]+)\\s*${sep === ':' ? ':' : '='}`))
      if (m && keys.includes(m[2]!) && !m[1]) return `${comment} ${MARK_REPLACED}${line}`
      return line
    })
    .join('\n')
}

/** Text with llmgw's top block first (top-level TOML keys must precede tables) and its tail block last. */
export function withBlocks(base: string, top: string[] | null, tail: string[] | null, comment = '#'): string {
  let body = base.replace(/\n+$/, '')
  const parts: string[] = []
  if (top?.length) parts.push(block(top, comment))
  if (body) parts.push(body)
  if (tail?.length) parts.push(block(tail, comment))
  return `${parts.join('\n\n')}\n`
}

export const tomlString = (s: string) => JSON.stringify(s)

// ---------- YAML documents (Continue) ----------

/** Run `fn` on a YAML document and return the new text, keeping comments. */
export function yamlEdit(text: string | null, fn: (doc: ReturnType<typeof parseDocument>) => void): string {
  const doc = parseDocument((text ?? '').replace(/^﻿/, ''))
  if (doc.errors.length) throw new Error(`not valid YAML: ${doc.errors[0]!.message}`)
  if (!doc.contents) doc.contents = doc.createNode({}) as any
  fn(doc)
  return doc.toString()
}

export { isMap, isSeq }
