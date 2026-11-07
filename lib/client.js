/**
 * Browser half of the insight-visual-flow preview shell.
 *
 * A plain-JavaScript client module (no build step) that registers:
 *  - one `main` panel keyed `visualflow`, and
 *  - one `sidebar.panellist` icon with the same id, so the panel is reachable.
 *
 * The three node rows are placeholders supplied by `loadNodes()`. That function
 * boundary is deliberately preserved: a later milestone can replace its body
 * with a real graph loader without touching the view or the registrations.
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

    const MONO_FONT = 'ui-monospace, SFMono-Regular, Menlo, Consolas, monospace'

    /**
     * Placeholder node source for M0.5.
     * @returns {Array<{ title: string, file: string, line: number }>}
     */
    function loadNodes() {
      return [
        { title: 'Project Map panel', file: 'lib/client.js', line: 44 },
        { title: 'Ping command', file: 'lib/index.js', line: 17 },
        { title: 'Bundle patch', file: 'cordis.patch.yml', line: 1 },
      ]
    }

    /**
     * The panel content. Deliberately static: no code parsing, graph building,
     * storage, network, editing, or click interaction in M0.5.
     */
    function ProjectMapPanel() {
      const nodes = loadNodes()
      return h(
        'section',
        {
          'data-visualflow-panel': 'project-map',
          style: {
            boxSizing: 'border-box',
            minHeight: '100%',
            padding: '32px',
            background: 'var(--dsw-alias-bg-base)',
            color: 'var(--dsw-alias-label-primary)',
          },
        },
        [
          h('header', { key: 'header', style: { marginBottom: '24px' } }, [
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
              'Project Map (preview)',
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
            'div',
            {
              key: 'nodes',
              style: {
                maxWidth: '720px',
                border: '1px solid var(--dsw-alias-border-l1)',
                borderRadius: '10px',
                background: 'var(--dsw-alias-bg-layer-1)',
                overflow: 'hidden',
              },
            },
            nodes.map((node, index) =>
              h(
                'div',
                {
                  key: `${node.file}:${node.line}:${index}`,
                  style: {
                    padding: '10px 16px',
                    fontSize: '14px',
                    lineHeight: 1.5,
                    borderTop:
                      index === 0 ? 'none' : '1px solid var(--dsw-alias-border-l1)',
                  },
                },
                [
                  h(
                    'span',
                    { key: 'title', style: { color: 'var(--dsw-alias-label-primary)' } },
                    node.title,
                  ),
                  h(
                    'span',
                    { key: 'separator', style: { color: 'var(--dsw-alias-label-secondary)' } },
                    ' — ',
                  ),
                  h(
                    'span',
                    {
                      key: 'location',
                      style: {
                        color: 'var(--dsw-alias-brand-primary)',
                        fontFamily: MONO_FONT,
                        fontSize: '12.5px',
                      },
                    },
                    `${node.file}:${node.line}`,
                  ),
                ],
              ),
            ),
          ),
        ],
      )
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
      inject: ['slots'],
      apply(ctx) {
        ctx.slots.inject('main', () =>
          ctx.slots.register(
            {
              name: 'main',
              key: PANEL_ID,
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
