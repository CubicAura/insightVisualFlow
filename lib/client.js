/**
 * Browser half of the insight-visual-flow preview shell.
 *
 * M1 step 1 replaces the M0.5 hardcoded rows with a Host RPC call:
 *   ctx.connection.rpc.call('/visualflow', 'status', {})
 * The panel owns the loading/error/ready state locally and keeps the same
 * `main` + `sidebar.panellist` registrations.
 *
 * The public Connection API requires the channel to start with `/`
 * (`CHANNEL_PATTERN` in `@deepseek-ai/dsh-client-connection`), so the call uses
 * `'/visualflow'` even though the logical channel is named `visualflow`.
 */

window.__ModuleLoader__.load({
  id: 'insight-visual-flow',
  factory(require) {
    const React = require('react')
    const h = React.createElement

    // Keep these two values in sync with package.json. The Client bundle has no
    // supported way to read the package manifest at runtime in this four-file
    // build, so they are constants rather than imports.
    const PLUGIN_NAME = 'insight-visual-flow'
    const PLUGIN_VERSION = '0.0.0'
    const PANEL_ID = 'visualflow'
    const RPC_CHANNEL = '/visualflow'
    const RPC_ENDPOINT = 'status'
    const SHARED_CHANNEL = '/api'
    const SHARED_ENDPOINT = 'visualflow/status'

    const MONO_FONT = 'ui-monospace, SFMono-Regular, Menlo, Consolas, monospace'

    const PANEL_STYLE = {
      boxSizing: 'border-box',
      minHeight: '100%',
      padding: '32px',
      background: 'var(--dsw-alias-bg-base)',
      color: 'var(--dsw-alias-label-primary)',
    }

    const CARD_STYLE = {
      maxWidth: '720px',
      boxSizing: 'border-box',
      border: '1px solid var(--dsw-alias-border-l1)',
      borderRadius: '10px',
      background: 'var(--dsw-alias-bg-layer-1)',
      padding: '16px',
    }

    const MUTED_STYLE = {
      margin: 0,
      color: 'var(--dsw-alias-label-secondary)',
      fontSize: '13px',
      lineHeight: 1.6,
    }

    const ERROR_STYLE = {
      margin: 0,
      color: 'var(--dsw-alias-state-error-primary)',
      fontSize: '13px',
      lineHeight: 1.6,
      overflowWrap: 'anywhere',
    }

    const RETRY_STYLE = {
      marginTop: '12px',
      padding: '6px 12px',
      borderRadius: '8px',
      border: '1px solid var(--dsw-alias-border-l2)',
      background: 'var(--dsw-alias-bg-layer-2)',
      color: 'var(--dsw-alias-label-primary)',
      fontSize: '13px',
      cursor: 'pointer',
    }

    const REFRESH_STYLE = {
      ...RETRY_STYLE,
      marginTop: 0,
    }

    const ROW_STYLE = {
      display: 'grid',
      gridTemplateColumns: '88px minmax(0, 1fr)',
      gap: '12px',
      padding: '6px 0',
      borderTop: '1px solid var(--dsw-alias-border-l1)',
    }

    const FIRST_ROW_STYLE = {
      ...ROW_STYLE,
      paddingTop: 0,
      borderTop: 'none',
    }

    const LABEL_STYLE = {
      color: 'var(--dsw-alias-label-secondary)',
      fontSize: '13px',
      lineHeight: 1.6,
    }

    const VALUE_STYLE = {
      margin: 0,
      color: 'var(--dsw-alias-label-primary)',
      fontSize: '13px',
      lineHeight: 1.6,
      overflowWrap: 'anywhere',
    }

    /**
     * One label/value row in the status card.
     * @param {{ label: string, value: string, mono?: boolean, first?: boolean }} props
     */
    function FactRow(props) {
      return h('div', { style: props.first ? FIRST_ROW_STYLE : ROW_STYLE }, [
        h('dt', { key: 'label', style: LABEL_STYLE }, props.label),
        h(
          'dd',
          {
            key: 'value',
            style: props.mono ? { ...VALUE_STYLE, fontFamily: MONO_FONT } : VALUE_STYLE,
          },
          props.value,
        ),
      ])
    }

    /**
     * Render the Host's flat node list as a file/symbol hierarchy. File rows
     * are `title — file:line`; symbol rows are indented one level and read
     * `name — kind — 第 N 行`.
     * @param {{ nodes: Array<object> }} props
     */
    function NodeList(props) {
      const files = []
      const children = new Map()

      for (const node of props.nodes) {
        if (node === null || typeof node !== 'object') continue
        if (node.parent === null || node.parent === undefined) {
          files.push(node)
        } else {
          const list = children.get(node.parent)
          if (list === undefined) children.set(node.parent, [node])
          else list.push(node)
        }
      }

      return h(
        'ul',
        {
          style: {
            listStyle: 'none',
            margin: '16px 0 0',
            padding: 0,
            borderTop: '1px solid var(--dsw-alias-border-l1)',
          },
        },
        files.map((file, index) => {
          const title =
            typeof file.title === 'string'
              ? file.title
              : typeof file.id === 'string'
                ? file.id
                : `File ${index + 1}`
          const filePath =
            typeof file.anchor?.file === 'string'
              ? file.anchor.file
              : typeof file.file === 'string'
                ? file.file
                : ''
          const line = Number.isFinite(file.anchor?.line) ? file.anchor.line : 1
          const symbols = children.get(file.id) ?? []

          return h(
            'li',
            {
              key: typeof file.id === 'string' ? file.id : `${index}`,
              style: {
                padding: '8px 0',
                borderBottom:
                  index === files.length - 1
                    ? 'none'
                    : '1px solid var(--dsw-alias-border-l1)',
                fontSize: '13px',
                lineHeight: 1.6,
                overflowWrap: 'anywhere',
              },
            },
            [
              h(
                'div',
                { key: 'file' },
                filePath === '' ? title : `${title} — ${filePath}:${line}`,
              ),
              symbols.length === 0
                ? null
                : h(
                    'ul',
                    {
                      key: 'symbols',
                      style: {
                        listStyle: 'none',
                        margin: '4px 0 0',
                        padding: '0 0 0 20px',
                      },
                    },
                    symbols.map((symbol, symbolIndex) => {
                      const name =
                        typeof symbol.name === 'string'
                          ? symbol.name
                          : typeof symbol.title === 'string'
                            ? symbol.title
                            : symbol.id
                      const kind = typeof symbol.kind === 'string' ? symbol.kind : 'symbol'
                      const symbolLine = Number.isFinite(symbol.anchor?.line)
                        ? symbol.anchor.line
                        : 1
                      return h(
                        'li',
                        {
                          key:
                            typeof symbol.id === 'string'
                              ? symbol.id
                              : `${symbolIndex}`,
                          style: {
                            padding: '4px 0',
                            fontSize: '12.5px',
                            lineHeight: 1.6,
                            overflowWrap: 'anywhere',
                          },
                        },
                        `${name} — ${kind} — 第 ${symbolLine} 行`,
                      )
                    }),
                  ),
            ],
          )
        }),
      )
    }

    /**
     * Build the panel component around the live Connection RPC face. The
     * component is created once per plugin activation, so its component
     * identity is stable across renders.
     * @param {{ call: (channel: string, endpoint: string, payload: unknown, signal?: AbortSignal) => Promise<any> }} rpc
     */
    function createProjectMapPanel(rpc) {
      function ProjectMapPanelBody(props) {
        const sessionId = typeof props.sessionId === 'string' ? props.sessionId : ''
        const [state, setState] = React.useState({ status: 'loading' })
        const [attempt, setAttempt] = React.useState(0)

        React.useEffect(() => {
          let cancelled = false
          const controller = new AbortController()

          setState({ status: 'loading' })

          const payload = { sessionId }
          const load = async () => {
            try {
              return await rpc.call(RPC_CHANNEL, RPC_ENDPOINT, payload, controller.signal)
            } catch (error) {
              if (controller.signal.aborted) throw error
              // DSH 0.2.1-rc.5 cannot register a custom rpc.handle channel
              // (the connection service's own ctx lacks webServer). The Host
              // registers the same status as a public exact /api Fetch route.
              return await rpc.call(SHARED_CHANNEL, SHARED_ENDPOINT, payload, controller.signal)
            }
          }

          load().then(
            (result) => {
              if (cancelled) return

              if (result !== null && typeof result === 'object' && result.ok === true) {
                const value =
                  result.value !== null && typeof result.value === 'object' ? result.value : {}
                setState({ status: 'ready', value })
                return
              }

              const message =
                result !== null &&
                typeof result === 'object' &&
                result.error !== null &&
                typeof result.error === 'object' &&
                typeof result.error.message === 'string'
                  ? result.error.message
                  : 'Unknown error'

              setState({ status: 'error', message })
            },
            (error) => {
              if (cancelled) return
              setState({
                status: 'error',
                message: error instanceof Error ? error.message : String(error),
              })
            },
          )

          return () => {
            cancelled = true
            controller.abort()
          }
        }, [attempt, sessionId])

        let body

        if (state.status === 'loading') {
          body = h(
            'div',
            { role: 'status', 'aria-live': 'polite', style: CARD_STYLE },
            h('p', { style: MUTED_STYLE }, 'Loading…'),
          )
        } else if (state.status === 'error') {
          body = h('div', { role: 'alert', style: CARD_STYLE }, [
            h('p', { key: 'message', style: ERROR_STYLE }, state.message),
            h(
              'button',
              {
                key: 'retry',
                type: 'button',
                style: RETRY_STYLE,
                onClick: () => setAttempt((current) => current + 1),
              },
              'Retry',
            ),
          ])
        } else {
          const value = state.value
          const nodes = Array.isArray(value.nodes) ? value.nodes : []
          const nodeCount =
            typeof value.nodeCount === 'number' ? value.nodeCount : nodes.length

          body = h('div', { role: 'status', 'aria-live': 'polite', style: CARD_STYLE }, [
            h('dl', { key: 'facts', style: { margin: 0 } }, [
              h(FactRow, {
                key: 'bound',
                label: 'project',
                value: value.bound === true ? 'bound' : 'not bound',
                first: true,
              }),
              h(FactRow, {
                key: 'source',
                label: 'source',
                value: typeof value.source === 'string' ? value.source : '—',
              }),
              h(FactRow, {
                key: 'session',
                label: 'session',
                value: value.sessionIdSeen === true ? 'yes' : 'no',
              }),
              h(FactRow, {
                key: 'nodes',
                label: 'nodes',
                value: String(nodeCount),
              }),
            ]),
            nodes.length === 0
              ? h(
                  'p',
                  { key: 'empty', style: { ...MUTED_STYLE, marginTop: '16px' } },
                  'No nodes yet — scanning lands in the next step.',
                )
              : h(NodeList, { key: 'node-list', nodes }),
            value.truncated === true
              ? h(
                  'p',
                  { key: 'truncated', style: { ...MUTED_STYLE, marginTop: '12px' } },
                  'Showing the first 2000 files; scanning stopped at the limit.',
                )
              : null,
          ])
        }

        const workspaceName =
          state.status === 'ready' &&
          state.value !== null &&
          typeof state.value === 'object' &&
          state.value.bound === true &&
          typeof state.value.workspaceName === 'string' &&
          state.value.workspaceName.length > 0
            ? state.value.workspaceName
            : ''
        const panelTitle =
          workspaceName === '' ? 'Project Map (preview)' : `Project Map — ${workspaceName}`

        const header = h(
          'header',
          {
            style: {
              display: 'flex',
              alignItems: 'flex-start',
              justifyContent: 'space-between',
              gap: '16px',
              marginBottom: '24px',
            },
          },
          [
            h('div', { key: 'heading' }, [
              h(
                'h1',
                {
                  key: 'title',
                  style: {
                    margin: 0,
                    fontSize: '22px',
                    fontWeight: 600,
                    lineHeight: 1.3,
                  },
                },
                panelTitle,
              ),
              h(
                'p',
                {
                  key: 'meta',
                  style: {
                    margin: '8px 0 0',
                    color: 'var(--dsw-alias-label-secondary)',
                    fontSize: '13px',
                  },
                },
                `Plugin: ${PLUGIN_NAME} · Version: ${PLUGIN_VERSION}`,
              ),
            ]),
            h(
              'button',
              {
                key: 'refresh',
                type: 'button',
                style: REFRESH_STYLE,
                disabled: state.status === 'loading',
                onClick: () => setAttempt((current) => current + 1),
              },
              'Refresh',
            ),
          ],
        )

        return h('section', { 'data-visualflow-panel': 'project-map', style: PANEL_STYLE }, header, body)
      }

      /**
       * The `main` slot is root-scoped: its inject callback receives no
       * sessionId on this Harness. Keep the requested inject face as the
       * primary source, then recover the current main-view Session through the
       * slot's documented `useSessions` standard prop (the same selector the
       * host's DocumentTitle uses). No global state is consulted.
       */
      function ProjectMapPanel(props) {
        const sessionsSessionId = props.useSessions((state) => {
          if (
            state === null ||
            typeof state !== 'object' ||
            state.byId === null ||
            typeof state.byId !== 'object'
          ) {
            return ''
          }
          const current = Object.values(state.byId).find(
            (session) => (session?.retainedBy?.mainView ?? 0) > 0,
          )
          return current !== null &&
            typeof current === 'object' &&
            typeof current.id === 'string'
            ? current.id
            : ''
        })
        const injectedSessionId = typeof props.sessionId === 'string' ? props.sessionId : ''
        const sessionId = injectedSessionId !== '' ? injectedSessionId : sessionsSessionId

        return h(ProjectMapPanelBody, { ...props, sessionId })
      }

      return ProjectMapPanel
    }

    /**
     * Sidebar entry icon. Inherits the active/hover color through currentColor.
     * @param {{ size?: number, active?: boolean }} props
     */
    function ProjectMapIcon(props) {
      const size = typeof props.size === 'number' ? props.size : 20
      return h(
        'svg',
        {
          viewBox: '0 0 24 24',
          width: size,
          height: size,
          'aria-hidden': true,
          focusable: false,
          style: { display: 'block' },
        },
        [
          h('path', {
            key: 'route',
            d: 'M4 6h16M4 12h9M4 18h6',
            fill: 'none',
            stroke: 'currentColor',
            strokeWidth: 1.8,
            strokeLinecap: 'round',
          }),
          h('circle', { key: 'a', cx: 19, cy: 12, r: 2.2, fill: 'currentColor' }),
          h('circle', { key: 'b', cx: 15, cy: 18, r: 2.2, fill: 'currentColor' }),
        ],
      )
    }

    return {
      inject: ['slots', 'connection'],
      apply(ctx) {
        const ProjectMapPanel = createProjectMapPanel(ctx.connection.rpc)

        ctx.slots.inject('main', () =>
          ctx.slots.register(
            {
              name: 'main',
              key: PANEL_ID,
              inject: (sessionId) => ({
                sessionId: typeof sessionId === 'string' ? sessionId : '',
              }),
            },
            ProjectMapPanel,
          ),
        )
        ctx.slots.inject('sidebar.panellist', () =>
          ctx.slots.register(
            {
              name: 'sidebar.panellist',
              id: PANEL_ID,
              order: 30,
              label: 'Project Map (preview)',
            },
            ProjectMapIcon,
          ),
        )
      },
    }
  },
})
