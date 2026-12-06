/**
 * Host half of the insight-visual-flow preview shell.
 *
 * M1 step 1 adds the `visualflow` RPC channel while keeping the M0.5 ping
 * command. The Host Connection service's public `rpc.handle` path is attempted
 * first. On DSH 0.2.1-rc.5 that call throws `cannot get property "webServer"
 * without inject` because the service's `rpc` getter captures the connection
 * plugin's own context (which declares only `credentials`) and `register()`
 * dereferences `owner.webServer`. The caller's `webServer` inject cannot change
 * that owner.
 *
 * To keep the panel functional on this release, the fallback registers the
 * same endpoint as a public exact Fetch route on the shared `/api` channel:
 * `POST /api/visualflow/status`. The client calls the requested
 * `/visualflow/status` first and transparently retries the fallback. On a
 * release where `rpc.handle` works, the custom channel is used and the
 * fallback is not registered.
 *
 * DSH's public slash-command grammar (`@deepseek-ai/dsh-commands`) accepts
 * lowercase letters, digits, `_` and `-` only, so a literal dot cannot be a
 * command name. We keep `visualflow.ping` as the stable definition id, try the
 * literal name first (for hosts whose grammar accepts it), and fall back to the
 * legal `visualflow-ping` slash name. The handler and result are identical.
 */

import { readdir, readFile, stat } from 'node:fs/promises'
import { basename, extname, join, relative, sep } from 'node:path'

export const inject = ['commands']

const VISUALFLOW_CHANNEL = '/visualflow'
const VISUALFLOW_ENDPOINT = 'status'
const SHARED_CHANNEL = '/api'
const SHARED_ENDPOINT = 'visualflow/status'
const SHARED_STATUS_PATH = '/api/visualflow/status'

const PING_DEFINITION = Object.freeze({
  definitionId: 'visualflow.ping',
  description: 'Project Map preview ping; returns pong.',
  handler: () => ({ kind: 'success', text: 'pong' }),
})

/**
 * Build the generic Connection failure object. `message` is the only field the
 * panel displays; `code` and `details` are required by the Client's response
 * envelope validator, so keep them present even for a simple failure.
 * @param {string} code
 * @param {string} message
 * @returns {{ ok: false, error: { code: string, message: string, details: object } }}
 */
function failure(code, message) {
  return { ok: false, error: { code, message, details: {} } }
}

/**
 * Resolve the Session's cwd when the caller supplied a readable session id.
 * Any unavailable or malformed lookup falls back to the Host process cwd.
 * @param {import('@deepseek-ai/cordis').Context} ctx
 * @param {unknown} payload
 * @returns {{ cwd: string, source: 'session' | 'process' }}
 */
function resolveCwd(ctx, payload) {
  const sessionId =
    payload !== null && typeof payload === 'object' && typeof payload.sessionId === 'string'
      ? payload.sessionId
      : undefined

  if (sessionId !== undefined) {
    try {
      const agents = typeof ctx.get === 'function' ? ctx.get('agents') : undefined
      const sessionCwd = agents?.get?.(sessionId)?.session?.header?.cwd
      if (typeof sessionCwd === 'string' && sessionCwd.length > 0) {
        return { cwd: sessionCwd, source: 'session' }
      }
    } catch {
      // An unavailable agents service or a detached session is not fatal here.
    }
  }

  return { cwd: process.cwd(), source: 'process' }
}

const SOURCE_EXTENSIONS = new Set(['.ts', '.tsx', '.js', '.jsx', '.mjs', '.cjs'])
const SKIPPED_DIRECTORIES = new Set(['node_modules', 'dist', 'build', '.git', '.next', 'coverage'])

/**
 * Classify a file by its lowercased extension (or exact name) so the Client can
 * group it. Unknown files are omitted from the node list entirely.
 * @param {string} name
 * @returns {'script' | 'doc' | 'config' | 'vcs' | null}
 */
function classifyFile(name) {
  const extension = extname(name).toLowerCase()
  if (SOURCE_EXTENSIONS.has(extension)) return 'script'
  if (extension === '.md') return 'doc'
  if (extension === '.json' || extension === '.yml') return 'config'
  if (name === '.gitignore') return 'vcs'
  return null
}
const MAX_FILES = 2000
const MAX_DEPTH = 8
const MAX_DIRECTORY_ENTRIES = 2000
const MAX_SYMBOLS_PER_FILE = 200
const MAX_CALL_EDGES = 80

const MAX_SCRIPT_BYTES = 1_000_000
const UNREAD_ROLE = '没有读出第 0 列声明'
const EMPTY_ROLE = '第 0 列没有具名声明'
const CAP_ROLE = '只列出前 200 个声明'
const IDENTIFIER = /^[A-Za-z_$][\w$]*$/

/**
 * Convert a platform relative path into the stable `/`-separated node id.
 * @param {string} path
 * @returns {string}
 */
function toPosixPath(path) {
  return path.split(sep).join('/')
}

/**
 * @param {string} text
 * @returns {string}
 */
function collapseSpace(text) {
  return text.trim().replace(/\s+/g, ' ')
}

/**
 * @param {string} line
 * @param {number} index
 * @returns {string}
 */
function previousNonSpace(line, index) {
  for (let cursor = index - 1; cursor >= 0; cursor -= 1) {
    const char = line[cursor]
    if (char !== ' ' && char !== '\t') return char
  }
  return ''
}

/**
 * A comma at paren, brace, bracket, and generic depth 0 separates two
 * bindings. Those lines are skipped whole so one name is never invented.
 * @param {string} line
 * @returns {boolean}
 */
function hasBindingComma(line) {
  let paren = 0
  let brace = 0
  let bracket = 0
  let angle = 0
  let quote = null
  let commaInsideUnclosedAngle = false

  for (let index = 0; index < line.length; index += 1) {
    const char = line[index]
    if (quote !== null) {
      if (char === '\\') {
        index += 1
        continue
      }
      if (char === quote) quote = null
      continue
    }
    if (char === '"' || char === "'" || char === '`') {
      quote = char
      continue
    }
    if (char === '/' && line[index + 1] === '/') break
    if (char === '(') paren += 1
    else if (char === ')') paren = Math.max(0, paren - 1)
    else if (char === '{') brace += 1
    else if (char === '}') brace = Math.max(0, brace - 1)
    else if (char === '[') bracket += 1
    else if (char === ']') bracket = Math.max(0, bracket - 1)
    else if (char === '<') {
      const previous = previousNonSpace(line, index)
      if (previous === '=' || previous === '>' || previous === ')' || /[\w$]/.test(previous)) {
        angle += 1
      }
    } else if (char === '>' && angle > 0 && line[index + 1] !== '=') {
      angle -= 1
    } else if (char === ',' && paren === 0 && brace === 0 && bracket === 0) {
      if (angle === 0) return true
      commaInsideUnclosedAngle = true
    }
  }

  return angle > 0 && commaInsideUnclosedAngle
}

/**
 * Drop a trailing line comment. The declaration kept for hover is the raw line.
 * @param {string} line
 * @returns {string}
 */
function stripLineComment(line) {
  let quote = null
  for (let index = 0; index < line.length; index += 1) {
    const char = line[index]
    if (quote !== null) {
      if (char === '\\') {
        index += 1
        continue
      }
      if (char === quote) quote = null
      continue
    }
    if (char === '"' || char === "'" || char === '`') {
      quote = char
      continue
    }
    if (char === '/' && line[index + 1] === '/') return line.slice(0, index)
  }
  return line
}

/**
 * @param {string} line
 * @returns {string}
 */
function codeWithoutStrings(line) {
  let quote = null
  let text = ''
  for (let index = 0; index < line.length; index += 1) {
    const char = line[index]
    if (quote !== null) {
      if (char === '\\') {
        index += 1
        continue
      }
      if (char === quote) quote = null
      continue
    }
    if (char === '"' || char === "'" || char === '`') {
      quote = char
      continue
    }
    text += char
  }
  return text
}

/**
 * @param {string} line
 * @param {string} word
 * @returns {number}
 */
function wordCount(line, word) {
  const matches = line.match(new RegExp(`\\b${word}\\b`, 'g'))
  return matches === null ? 0 : matches.length
}

/**
 * True when a block comment opens on this line and does not close.
 * @param {string} line
 * @returns {boolean}
 */
function opensUnclosedBlock(line) {
  let quote = null
  for (let index = 0; index < line.length; index += 1) {
    const char = line[index]
    if (quote !== null) {
      if (char === '\\') {
        index += 1
        continue
      }
      if (char === quote) quote = null
      continue
    }
    if (char === '"' || char === "'" || char === '`') {
      quote = char
      continue
    }
    if (char === '/' && line[index + 1] === '/') return false
    if (char === '/' && line[index + 1] === '*') {
      const close = line.indexOf('*/', index + 2)
      if (close === -1) return true
      index = close + 1
    }
  }
  return false
}

/**
 * @param {string} text
 * @returns {string | null}
 */
function firstSentence(text) {
  const trimmed = text.trim()
  if (trimmed.length === 0 || trimmed.includes('@')) return null
  let end = trimmed.length
  const period = trimmed.indexOf('.')
  const fullStop = trimmed.indexOf('。')
  if (period !== -1) end = Math.min(end, period + 1)
  if (fullStop !== -1) end = Math.min(end, fullStop + 1)
  let sentence = trimmed.slice(0, end).trim()
  if (sentence.length === 0 || sentence.includes('@')) return null
  if (sentence.length > 160) sentence = `${sentence.slice(0, 160)}…`
  return sentence
}

/**
 * The closed JSDoc block sitting directly above a declaration, first sentence only.
 * @param {string[]} lines
 * @param {number} index
 * @returns {string | null}
 */
function docSentenceAbove(lines, index) {
  let end = index - 1
  while (end >= 0 && lines[end].trim() === '') end -= 1
  if (end < 0 || !lines[end].includes('*/')) return null

  const startLimit = Math.max(0, end - 30)
  let start = -1
  for (let cursor = end; cursor >= startLimit; cursor -= 1) {
    if (lines[cursor].includes('/**')) {
      start = cursor
      break
    }
  }
  if (start < 0) return null

  for (let cursor = start; cursor <= end; cursor += 1) {
    const trimmed = lines[cursor].trim()
    const commentLine =
      trimmed.startsWith('/**') ||
      trimmed.startsWith('*') ||
      trimmed === '*/' ||
      trimmed.endsWith('*/')
    if (!commentLine) return null
  }

  const parts = []
  for (let cursor = start; cursor <= end; cursor += 1) {
    let text = lines[cursor].trim()
    if (text.endsWith('*/')) text = text.slice(0, -2).trim()
    if (text.startsWith('/**')) text = text.slice(3).trim()
    else if (text.startsWith('*')) text = text.slice(1).trim()
    if (text.length === 0) continue
    if (text.startsWith('@')) break
    parts.push(text)
  }
  return firstSentence(parts.join(' '))
}

/**
 * @param {string} line
 * @returns {string}
 */
function clipDecl(line) {
  const text = line.trimEnd()
  if (text.length <= 200) return text
  return `${text.slice(0, 200)}…`
}

/**
 * @param {number} count
 * @param {boolean} truncated
 * @returns {string}
 */
function columnZeroRole(count, truncated) {
  if (truncated) return CAP_ROLE
  if (count === 0) return EMPTY_ROLE
  return `第 0 列声明 ${count} 个`
}

/**
 * @param {{ name: string, kind: string }} item
 * @returns {boolean}
 */
function acceptName(item) {
  if (item.kind === 'export * from') {
    return item.name.length > 0 && !item.name.includes('\n') && !item.name.includes('\r')
  }
  return IDENTIFIER.test(item.name)
}

/**
 * @param {string} body
 * @returns {Array<{ name: string, kind: string }>}
 */
function namedSpecifiers(body) {
  const parts = body.split(',').map((part) => part.trim()).filter((part) => part.length > 0)
  if (parts.length === 0) return []
  /** @type {Array<{ name: string, kind: string }>} */
  const items = []
  for (const part of parts) {
    if (/\btype\b/.test(part)) return []
    const match = /^([A-Za-z_$][\w$]*)(?:\s+as\s+([A-Za-z_$][\w$]*))?$/.exec(part)
    if (match === null) return []
    items.push({ name: match[2] || match[1], kind: 'export from' })
  }
  return items
}

/**
 * `export … from` lines. `null` means this line is not a re-export.
 * An empty array means the line was recognized and deliberately emits nothing.
 * @param {string} line
 * @returns {Array<{ name: string, kind: string }> | null}
 */
function matchReexport(line) {
  const star = /^export\s+\*\s+from\s+(['"])([^'"\\]*)\1\s*;?\s*$/.exec(line)
  if (star !== null) {
    if (star[2].length === 0) return []
    return [{ name: star[2], kind: 'export * from' }]
  }
  if (/^export\s+\*/.test(line)) return []

  const named = /^export\s*\{([^}]*)\}\s*from\s+(['"])([^'"\\]*)\2\s*;?\s*$/.exec(line)
  if (named !== null) return namedSpecifiers(named[1])
  if (/^export\s*\{/.test(line)) return []
  return null
}

/**
 * A column-0 `const` whose same line is a function or parenthesized arrow.
 * @param {string} line
 * @returns {{ name: string, kind: string } | null}
 */
function matchConstFunction(line) {
  const head = /^(?:export\s+)?const\s+([A-Za-z_$][\w$]*)\s*=\s*/.exec(line)
  if (head === null) return null
  const rest = line.slice(head[0].length)
  if (/^(?:async\s+)?function\b/.test(rest)) return { name: head[1], kind: 'function' }
  if (!/^(?:async\s+)?\(/.test(rest)) return null

  const start = rest.indexOf('(')
  let depth = 0
  for (let index = start; index < rest.length; index += 1) {
    const char = rest[index]
    if (char === '(') depth += 1
    else if (char === ')') {
      depth -= 1
      if (depth === 0) {
        if (/^\s*=>/.test(rest.slice(index + 1))) return { name: head[1], kind: 'function' }
        return null
      }
    }
  }
  return null
}

/**
 * @param {string} line
 * @returns {{ name: string, kind: string } | null}
 */
function matchOne(line) {
  let match
  if ((match = /^(export\s+default\s+async\s+function)\b(?:\s+([A-Za-z_$][\w$]*))?/.exec(line)) !== null) {
    return { name: match[2] || 'default', kind: collapseSpace(match[1]) }
  }
  if ((match = /^(export\s+default\s+function)\b(?:\s+([A-Za-z_$][\w$]*))?/.exec(line)) !== null) {
    return { name: match[2] || 'default', kind: collapseSpace(match[1]) }
  }
  if ((match = /^(export\s+default\s+class)\b(?:\s+([A-Za-z_$][\w$]*))?/.exec(line)) !== null) {
    return { name: match[2] || 'default', kind: collapseSpace(match[1]) }
  }
  if ((match = /^(export\s+async\s+function)\s+([A-Za-z_$][\w$]*)\b/.exec(line)) !== null) {
    return { name: match[2], kind: collapseSpace(match[1]) }
  }
  if ((match = /^(export\s+function)\s+([A-Za-z_$][\w$]*)\b/.exec(line)) !== null) {
    return { name: match[2], kind: collapseSpace(match[1]) }
  }
  if ((match = /^(export\s+class)\s+([A-Za-z_$][\w$]*)\b/.exec(line)) !== null) {
    return { name: match[2], kind: collapseSpace(match[1]) }
  }
  if ((match = /^(export\s+interface)\s+([A-Za-z_$][\w$]*)\b/.exec(line)) !== null) {
    return { name: match[2], kind: collapseSpace(match[1]) }
  }
  if ((match = /^(export\s+type)\s+([A-Za-z_$][\w$]*)\b/.exec(line)) !== null) {
    return { name: match[2], kind: collapseSpace(match[1]) }
  }
  if ((match = /^(export\s+enum)\s+([A-Za-z_$][\w$]*)\b/.exec(line)) !== null) {
    return { name: match[2], kind: collapseSpace(match[1]) }
  }
  if ((match = /^(export\s+const|export\s+let|export\s+var)\s+([A-Za-z_$][\w$]*)\s*=/.exec(line)) !== null) {
    return { name: match[2], kind: collapseSpace(match[1]) }
  }
  if ((match = /^(async\s+function)\s+([A-Za-z_$][\w$]*)\b/.exec(line)) !== null) {
    return { name: match[2], kind: collapseSpace(match[1]) }
  }
  if ((match = /^(function)\s+([A-Za-z_$][\w$]*)\b/.exec(line)) !== null) {
    return { name: match[2], kind: collapseSpace(match[1]) }
  }
  if ((match = /^(class)\s+([A-Za-z_$][\w$]*)\b/.exec(line)) !== null) {
    return { name: match[2], kind: collapseSpace(match[1]) }
  }
  if ((match = /^exports\.([A-Za-z_$][\w$]*)\s*=/.exec(line)) !== null) {
    return { name: match[1], kind: 'exports' }
  }
  if ((match = /^module\.exports\s*=\s*(?:async\s+function|function|class)\b(?:\s+([A-Za-z_$][\w$]*))?/.exec(line)) !== null) {
    return { name: match[1] || 'default', kind: 'module.exports' }
  }
  return null
}

/**
 * @param {string} line comment-stripped, strings kept
 * @returns {Array<{ name: string, kind: string }>}
 */
function matchLine(line) {
  const reexport = matchReexport(line)
  if (reexport !== null) return reexport
  const counted = codeWithoutStrings(line)
  if (wordCount(counted, 'function') > 1 || wordCount(counted, 'class') > 1) return []
  if (hasBindingComma(line)) return []
  const constFunction = matchConstFunction(line)
  if (constFunction !== null) return [constFunction]
  const one = matchOne(line)
  if (one !== null) return [one]
  return []
}

/**
 * Direct call to `name` in body text that already has strings and comments removed.
 * Skips `function name(` / `new name(` and property access (`foo.name(`).
 * @param {string} body
 * @param {string} name
 * @returns {boolean}
 */
function callsName(body, name) {
  let from = 0
  while (from <= body.length - name.length) {
    const at = body.indexOf(name, from)
    if (at < 0) return false
    from = at + name.length
    const prev = at === 0 ? '' : body[at - 1]
    if (prev !== '' && /[A-Za-z0-9_$.]/.test(prev)) continue
    let cursor = at + name.length
    while (cursor < body.length && /[ \t\n\r]/.test(body[cursor])) cursor += 1
    if (body[cursor] !== '(') continue
    const lead = body.slice(Math.max(0, at - 16), at)
    if (/\b(?:function|new)\s*$/.test(lead)) continue
    return true
  }
  return false
}

/**
 * Text of a column-0 function body, with strings and comments removed.
 * The brace body starts at the first `{` outside the parameter list. An `=>`
 * expression is kept when there is no brace body. Calls inside parameter
 * defaults are outside this text.
 * @param {string[]} lines
 * @param {number} start zero-based declaration line
 * @returns {string}
 */
function functionBodyText(lines, start) {
  let paren = 0
  let brace = 0
  let quote = null
  let block = false
  let phase = 'sig'
  let text = ''

  for (let li = start; li < lines.length; li += 1) {
    const line = lines[li]
    for (let i = 0; i < line.length; i += 1) {
      const char = line[i]
      const next = line[i + 1]

      if (block) {
        if (char === '*' && next === '/') {
          block = false
          i += 1
        }
        continue
      }
      if (quote !== null) {
        if (char === '\\') {
          i += 1
          continue
        }
        if (char === quote) quote = null
        continue
      }
      if (char === '"' || char === "'" || char === '`') {
        quote = char
        continue
      }
      if (char === '/' && next === '/') {
        if (phase === 'expr') return text
        break
      }
      if (char === '/' && next === '*') {
        block = true
        i += 1
        continue
      }

      if (phase === 'awaitBrace') {
        if (char === ' ' || char === '\t' || char === '\r') continue
        if (char === '{') {
          phase = 'block'
          brace = 1
          continue
        }
        phase = 'expr'
        text += char
        continue
      }

      if (phase === 'sig') {
        if (char === '(') {
          paren += 1
          continue
        }
        if (char === ')') {
          if (paren > 0) paren -= 1
          continue
        }
        if (paren > 0) continue
        if (char === '=' && next === '>') {
          phase = 'awaitBrace'
          i += 1
          continue
        }
        if (char === '{') {
          phase = 'block'
          brace = 1
          continue
        }
        continue
      }

      if (phase === 'expr') {
        text += char
        continue
      }

      if (char === '{') brace += 1
      else if (char === '}') {
        brace -= 1
        if (brace === 0) return text
      }
      text += char
    }

    if (phase === 'expr') return text
    if (phase === 'block') text += '\n'
  }

  return phase === 'block' ? text : ''
}

/**
 * Same-file direct calls between column-0 functions. One edge per ordered pair,
 * no self-calls. Dynamic calls and `foo.bar()` are omitted.
 * @param {string[]} lines
 * @param {object[]} nodes
 * @returns {Array<{ from: string, to: string }>}
 */
function callsBetween(lines, nodes) {
  /** @type {object[]} */
  const functions = []
  const seenNames = new Set()
  for (const node of nodes) {
    if (typeof node.kind !== 'string' || !node.kind.includes('function')) continue
    if (typeof node.name !== 'string' || seenNames.has(node.name)) continue
    if (!IDENTIFIER.test(node.name)) continue
    seenNames.add(node.name)
    functions.push(node)
  }
  if (functions.length < 2) return []

  /** @type {Map<string, string>} */
  const bodies = new Map()
  for (const fn of functions) {
    const line = fn.anchor?.line
    bodies.set(fn.id, Number.isFinite(line) ? functionBodyText(lines, line - 1) : '')
  }

  /** @type {Array<{ from: string, to: string }>} */
  const edges = []
  const seen = new Set()
  for (const fn of functions) {
    const body = bodies.get(fn.id) ?? ''
    if (body.length === 0) continue
    for (const other of functions) {
      if (other.id === fn.id) continue
      if (!callsName(body, other.name)) continue
      const key = `${fn.id}>${other.id}`
      if (seen.has(key)) continue
      seen.add(key)
      edges.push({ from: fn.id, to: other.id })
      if (edges.length >= MAX_CALL_EDGES) return edges
    }
  }
  return edges
}

/**
 * Column-0 named declarations. Indented declarations, ambiguous lines, and
 * lines inside block comments produce no node. The result never throws.
 * @param {string} content
 * @param {string} file relative, `/`-separated path
 * @returns {{ nodes: object[], edges: Array<{ from: string, to: string }>, truncated: boolean, role: string }}
 */
function parseColumnZeroDeclarations(content, file) {
  const source = content.charCodeAt(0) === 0xfeff ? content.slice(1) : content
  const lines = source.split(/\r?\n/)
  /** @type {object[]} */
  const nodes = []
  const seen = new Set()
  let truncated = false
  let inBlock = false

  for (let index = 0; index < lines.length; index += 1) {
    if (truncated) break
    const line = lines[index]

    if (inBlock) {
      if (line.includes('*/')) inBlock = false
      continue
    }
    if (line.startsWith('/*')) {
      if (!line.includes('*/')) inBlock = true
      continue
    }

    const found = matchLine(stripLineComment(line))
    if (found.length > 0) {
      const decl = clipDecl(line)
      const doc = decl.length === 0 ? null : docSentenceAbove(lines, index)
      const lineNumber = index + 1
      for (const item of found) {
        if (nodes.length >= MAX_SYMBOLS_PER_FILE) {
          truncated = true
          break
        }
        if (!acceptName(item) || decl.length === 0 || item.kind.length === 0) continue
        const id = `${file}:${lineNumber}:${item.name}`
        if (seen.has(id)) continue
        seen.add(id)
        /** @type {object} */
        const node = {
          id,
          name: item.name,
          kind: item.kind,
          anchor: { file, line: lineNumber },
          parent: file,
          status: 'unknown',
          decl,
          seq: nodes.length,
        }
        if (doc !== null) node.doc = doc
        nodes.push(node)
      }
    }

    if (!truncated && opensUnclosedBlock(line)) inBlock = true
  }

  let edges = []
  try {
    edges = callsBetween(lines, nodes)
  } catch {
    edges = []
  }

  return { nodes, edges, truncated, role: columnZeroRole(nodes.length, truncated) }
}

/**
 * Declarations for one script's text. Empty, NUL, and an internal failure
 * stay a successful empty result so one file cannot break the map.
 * @param {string} content
 * @param {string} file
 * @returns {{ nodes: object[], edges: Array<{ from: string, to: string }>, truncated: boolean, role: string }}
 */
function declarationsFromScript(content, file) {
  try {
    if (typeof content !== 'string' || content.length === 0 || content.includes('\0')) {
      return { nodes: [], edges: [], truncated: false, role: UNREAD_ROLE }
    }
    return parseColumnZeroDeclarations(content, file)
  } catch {
    return { nodes: [], edges: [], truncated: false, role: UNREAD_ROLE }
  }
}

/**
 * @param {string} absolute
 * @param {string} file
 * @returns {Promise<{ nodes: object[], edges: Array<{ from: string, to: string }>, truncated: boolean, role: string }>}
 */
async function readScriptDeclarations(absolute, file) {
  try {
    const info = await stat(absolute)
    if (!info.isFile() || info.size === 0 || info.size > MAX_SCRIPT_BYTES) {
      return { nodes: [], edges: [], truncated: false, role: UNREAD_ROLE }
    }
    const content = await readFile(absolute, 'utf8')
    return declarationsFromScript(content, file)
  } catch {
    return { nodes: [], edges: [], truncated: false, role: UNREAD_ROLE }
  }
}

const ROLE_MAX = 80

/**
 * One derived sentence for this scan. It is not intent and it is not written
 * to disk; a later file index can persist the same string.
 * @param {string} text
 * @returns {string}
 */
function clipRole(text) {
  if (text.length <= ROLE_MAX) return text
  return `${text.slice(0, ROLE_MAX - 1)}…`
}

/**
 * @param {string} content
 * @returns {string}
 */
function roleFromMarkdown(content) {
  const lines = content.split(/\r?\n/)
  const limit = Math.min(lines.length, 40)
  for (let index = 0; index < limit; index += 1) {
    const line = lines[index].trim()
    if (line.length === 0) continue
    const match = /^#\s+(.+)$/.exec(line)
    if (match !== null) return clipRole(match[1].trim())
    return '文档'
  }
  return '文档'
}

/**
 * @param {string} content
 * @returns {string}
 */
function roleFromPackageJson(content) {
  try {
    const parsed = JSON.parse(content)
    if (typeof parsed.description === 'string' && parsed.description.trim().length > 0) {
      return clipRole(parsed.description.trim())
    }
  } catch {
    // A broken manifest still gets the category sentence.
  }
  return '包清单'
}

/**
 * Recursively list source files below `root`, the column-0 declarations of each
 * script, and direct calls between that file's column-0 functions.
 * Read-only; every limit stops or truncates the scan. Any filesystem error
 * propagates to the handler, which converts it into a safe failure without
 * echoing paths.
 * @param {string} root
 * @returns {Promise<{ nodes: object[], edges: object[], truncated: boolean }>}
 */
async function scanSourceFiles(root) {
  const nodes = []
  const edges = []
  let fileCount = 0
  let truncated = false
  let stopped = false

  async function walk(directory, depth) {
    if (stopped) return

    if (depth > MAX_DEPTH) {
      truncated = true
      stopped = true
      return
    }

    const entries = await readdir(directory, { withFileTypes: true })
    const overflow = entries.length > MAX_DIRECTORY_ENTRIES
    if (overflow) truncated = true
    const visible = overflow ? entries.slice(0, MAX_DIRECTORY_ENTRIES) : entries

    for (const entry of visible) {
      if (stopped) break

      if (entry.isDirectory()) {
        if (entry.name.startsWith('.') || SKIPPED_DIRECTORIES.has(entry.name)) continue
        await walk(join(directory, entry.name), depth + 1)
        continue
      }

      if (!entry.isFile()) continue
      const category = classifyFile(entry.name)
      if (category === null) continue

      if (fileCount >= MAX_FILES) {
        truncated = true
        stopped = true
        break
      }

      const absolute = join(directory, entry.name)
      const file = toPosixPath(relative(root, absolute))
      let role = category === 'vcs' ? '版本忽略规则' : '配置文件'
      /** @type {{ nodes: object[], edges?: object[], role: string } | null} */
      let parsed = null

      if (category === 'script') {
        parsed = await readScriptDeclarations(absolute, file)
        role = parsed.role
      } else if (category === 'doc') {
        role = roleFromMarkdown(await readFile(absolute, 'utf8'))
      } else if (category === 'config' && entry.name === 'package.json') {
        role = roleFromPackageJson(await readFile(absolute, 'utf8'))
      }

      nodes.push({
        id: file,
        title: basename(entry.name),
        kind: 'file',
        anchor: { file, line: 1 },
        parent: null,
        status: 'unknown',
        category,
        role,
      })
      fileCount += 1

      if (parsed !== null) {
        nodes.push(...parsed.nodes)
        if (Array.isArray(parsed.edges)) edges.push(...parsed.edges)
      }
    }

    if (overflow) {
      truncated = true
      stopped = true
    }
  }

  await walk(root, 0)
  nodes.sort((left, right) => {
    const leftGroup = left.parent ?? left.id
    const rightGroup = right.parent ?? right.id
    if (leftGroup !== rightGroup) return leftGroup < rightGroup ? -1 : 1
    if (left.id !== right.id) return left.id < right.id ? -1 : 1
    return 0
  })
  return { nodes, edges, truncated }
}

/**
 * The single `status` endpoint. It never throws to the transport: every path
 * returns a ConnectionRpcHandlerResult, including failures. The shared
 * fallback route passes the endpoint `visualflow/status`; the custom channel
 * passes `status`.
 * @param {import('@deepseek-ai/cordis').Context} ctx
 * @returns {(endpoint: string, payload: unknown) => Promise<{ ok: true, value: object } | { ok: false, error: object }>}
 */
function createStatusHandler(ctx) {
  return async function handleVisualflowRpc(endpoint, payload) {
    try {
      if (endpoint !== VISUALFLOW_ENDPOINT && endpoint !== SHARED_ENDPOINT) {
        return failure(
          'visualflow/unknown-endpoint',
          `Unknown visualflow endpoint: ${String(endpoint)}`,
        )
      }

      const sessionId =
        payload !== null && typeof payload === 'object' && typeof payload.sessionId === 'string'
          ? payload.sessionId
          : undefined

      const { cwd, source } = resolveCwd(ctx, payload)
      const workspaceName = typeof cwd === 'string' ? basename(cwd) : ''

      let scan
      try {
        scan = await scanSourceFiles(cwd)
      } catch (error) {
        const code =
          error !== null && typeof error === 'object' && typeof error.code === 'string'
            ? error.code
            : 'SCAN_FAILED'
        return failure(
          'visualflow/scan-failed',
          `Unable to scan the project directory (${code}).`,
        )
      }

      return {
        ok: true,
        value: {
          bound: source === 'session',
          workspaceName: workspaceName.length > 0 ? workspaceName : null,
          source,
          sessionIdSeen: typeof sessionId === 'string' && sessionId.length > 0,
          nodes: scan.nodes,
          edges: scan.edges,
          nodeCount: scan.nodes.length,
          truncated: scan.truncated,
        },
      }
    } catch (error) {
      return failure(
        'visualflow/internal',
        error instanceof Error ? error.message : String(error),
      )
    }
  }
}

/**
 * Speak the public Connection RPC envelope on an exact Fetch route. The
 * browser Client uses `ctx.connection.rpc.call('/api', 'visualflow/status', {})`;
 * the shared `/api` handler dispatches this exact route before Gateway's
 * interceptor. The envelope shape mirrors `serverResponseSchema`.
 * @param {Request} request
 * @param {(endpoint: string, payload: unknown) => Promise<object>} handler
 * @returns {Promise<Response>}
 */
async function handleSharedRpcRequest(request, handler) {
  let body
  try {
    body = await request.json()
  } catch {
    return new Response('body is not JSON', { status: 400 })
  }

  if (
    body === null ||
    typeof body !== 'object' ||
    body.type !== 'client-request' ||
    typeof body.rpcId !== 'string' ||
    typeof body.method !== 'string'
  ) {
    return new Response('invalid client-request', { status: 400 })
  }

  const result = await handler(body.method, body.payload)
  return Response.json({ type: 'server-response', rpcId: body.rpcId, result })
}

/**
 * Register the requested custom channel, or the exact `/api` status route when
 * the installed release's `rpc.handle` fails before registering. Registrations
 * are owned by the injected child context.
 * @param {import('@deepseek-ai/cordis').Context} ctx
 * @param {import('@deepseek-ai/cordis').Context} c
 */
function registerVisualflowRpc(ctx, c) {
  const handler = createStatusHandler(ctx)

  try {
    c.effect(
      () => c.connection.rpc.handle(VISUALFLOW_CHANNEL, handler),
      'insight-visual-flow: visualflow RPC',
    )
  } catch {
    // 0.2.1-rc.5: rpc.handle dereferences owner.webServer on the connection
    // service's own context, so the custom channel cannot register. The
    // public exact Fetch route below is always registered as the fallback.
  }

  c.effect(
    () =>
      c.connection.fetch.register({
        path: SHARED_STATUS_PATH,
        methods: ['POST'],
        requestBody: 'buffered',
        fetch: (request) => handleSharedRpcRequest(request, handler),
      }),
    'insight-visual-flow: /api status fallback',
  )
}

/**
 * Register the ping command under the requested name when the host allows it,
 * otherwise under the closest legal slash name.
 * @param {import('@deepseek-ai/cordis').Context} ctx
 * @returns {() => void} the exact command disposer
 */
function registerPing(ctx) {
  const definition = { ...PING_DEFINITION, name: 'visualflow.ping' }
  try {
    return ctx.commands.register(definition)
  } catch (error) {
    if (!(error instanceof TypeError) || !/^command name /.test(error.message)) throw error
    return ctx.commands.register({ ...PING_DEFINITION, name: 'visualflow-ping' })
  }
}

/**
 * @param {import('@deepseek-ai/cordis').Context} ctx
 */
export function apply(ctx) {
  ctx.effect(() => registerPing(ctx), 'insight-visual-flow: ping command')

  ctx.inject(['connection'], (c) => {
    registerVisualflowRpc(ctx, c)
  })
}
