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
      const sessionCwd = ctx.agents?.get(sessionId)?.session?.header?.cwd
      if (typeof sessionCwd === 'string' && sessionCwd.length > 0) {
        return { cwd: sessionCwd, source: 'session' }
      }
    } catch {
      // An unavailable agents service or a detached session is not fatal here.
    }
  }

  return { cwd: process.cwd(), source: 'process' }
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

      const { source } = resolveCwd(ctx, payload)
      return {
        ok: true,
        value: {
          bound: source === 'session',
          source,
          nodes: [],
          nodeCount: 0,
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
