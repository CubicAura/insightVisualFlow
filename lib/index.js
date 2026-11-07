/**
 * Host half of the insight-visual-flow preview shell.
 *
 * The only host responsibility in M0.5 is the `visualflow.ping` command. The
 * panel is a Client module owned by `lib/client.js`; the host row exists so the
 * Loader mounts the package and therefore scans its `dsh.client` entry.
 *
 * DSH's public slash-command grammar (`@deepseek-ai/dsh-commands`) accepts
 * lowercase letters, digits, `_` and `-` only, so a literal dot cannot be a
 * command name. We keep `visualflow.ping` as the stable definition id, try the
 * literal name first (for hosts whose grammar accepts it), and fall back to the
 * legal `visualflow-ping` slash name. The handler and result are identical.
 */

export const inject = ['commands']

const PING_DEFINITION = Object.freeze({
  definitionId: 'visualflow.ping',
  description: 'Project Map preview ping; returns pong.',
  handler: () => ({ kind: 'success', text: 'pong' }),
})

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
}
