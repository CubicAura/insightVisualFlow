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

import { readdir, readFile } from 'node:fs/promises'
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

const EXPORT_FUNCTION = /^export\s+(async\s+)?function\s+([A-Za-z_$][\w$]*)/
const EXPORT_CLASS = /^export\s+class\s+([A-Za-z_$][\w$]*)/
const EXPORT_VARIABLE = /^export\s+(const|let|var)\s+([A-Za-z_$][\w$]*)\s*=/
const EXPORT_DEFAULT = /^export\s+default\s+(async\s+)?(function|class)\s*([A-Za-z_$][\w$]*)?/

/**
 * Convert a platform relative path into the stable `/`-separated node id.
 * @param {string} path
 * @returns {string}
 */
function toPosixPath(path) {
  return path.split(sep).join('/')
}

/**
 * Extract top-level export declarations from one file by reading it line by
 * line. Only lines that begin with `export` are considered; no parser or
 * third-party dependency is involved.
 * @param {string} content
 * @param {string} file relative, `/`-separated path
 * @returns {{ nodes: object[], truncated: boolean }}
 */
function parseExportSymbols(content, file) {
  const nodes = []
  let count = 0
  let truncated = false
  const lines = content.split(/\r?\n/)

  for (let index = 0; index < lines.length; index += 1) {
    const line = lines[index]
    let match
    let name
    let kind

    if ((match = EXPORT_FUNCTION.exec(line)) !== null) {
      name = match[2]
      kind = 'function'
    } else if ((match = EXPORT_CLASS.exec(line)) !== null) {
      name = match[1]
      kind = 'class'
    } else if ((match = EXPORT_VARIABLE.exec(line)) !== null) {
      name = match[2]
      kind = 'const'
    } else if ((match = EXPORT_DEFAULT.exec(line)) !== null) {
      name = match[3] || 'default'
      kind = match[2]
    } else {
      continue
    }

    if (count >= MAX_SYMBOLS_PER_FILE) {
      truncated = true
      break
    }

    count += 1
    nodes.push({
      id: `${file}#${name}`,
      name,
      kind,
      anchor: { file, line: index + 1 },
      parent: file,
      status: 'unknown',
    })
  }

  return { nodes, truncated }
}

/**
 * Recursively list source files below `root` and their top-level exports.
 * Read-only; every limit stops or truncates the scan. Any filesystem error
 * propagates to the handler, which converts it into a safe failure without
 * echoing paths.
 * @param {string} root
 * @returns {Promise<{ nodes: object[], truncated: boolean }>}
 */
async function scanSourceFiles(root) {
  const nodes = []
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
      nodes.push({
        id: file,
        title: basename(entry.name),
        kind: 'file',
        anchor: { file, line: 1 },
        parent: null,
        status: 'unknown',
        category,
      })
      fileCount += 1

      if (category !== 'script') continue
      const content = await readFile(absolute, 'utf8')
      const parsed = parseExportSymbols(content, file)
      if (parsed.truncated) truncated = true
      nodes.push(...parsed.nodes)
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
  return { nodes, truncated }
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
