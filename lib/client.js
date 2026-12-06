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
     * One function's direct callers (above) and callees (below). The column of
     * cards stays on the map; this pane is the only call drawing.
     * @param {{
     *   shown: object | null,
     *   callers: object[],
     *   callees: object[],
     *   onPick: (node: object) => void,
     *   onEnter: (node: object) => void,
     *   onLeave: () => void,
     * }} props
     */
    function CallFlow(props) {
      const ROW = 44
      const CARD_H = 36
      const CARD_W = 214
      const CARD_X = 34
      const SPINE_X = 12
      const shown = props.shown === null || typeof props.shown !== 'object' ? null : props.shown
      const callers = Array.isArray(props.callers) ? props.callers : []
      const callees = Array.isArray(props.callees) ? props.callees : []
      const paneStyle = {
        flex: '0 0 280px',
        width: 280,
        boxSizing: 'border-box',
        overflow: 'auto',
        borderLeft: '1px solid var(--dsw-alias-border-l1)',
        padding: '16px 12px',
      }
      const leavePane = (event) => {
        const next = event.relatedTarget
        try {
          if (next !== null && event.currentTarget.contains(next)) return
        } catch {
          // relatedTarget is not a Node when the pointer leaves the document.
        }
        props.onLeave()
      }

      if (shown === null) {
        return h(
          'aside',
          { 'data-call-flow': 'true', style: paneStyle, onMouseLeave: leavePane },
          h('p', { style: MUTED_STYLE }, '点一个函数查看调用'),
        )
      }

      const selfY = callers.length === 0 ? 0 : callers.length * ROW + 12
      const calleeBase = selfY + ROW + (callees.length === 0 ? 0 : 12)
      const placed = [
        ...callers.map((node, index) => ({ node, role: 'caller', y: index * ROW })),
        { node: shown, role: 'self', y: selfY },
        ...callees.map((node, index) => ({ node, role: 'callee', y: calleeBase + index * ROW })),
      ]
      const height = placed[placed.length - 1].y + CARD_H
      const mid = (y) => y + CARD_H / 2
      const segments = []
      if (placed.length > 1) {
        const mids = placed.map((item) => mid(item.y))
        segments.push({
          x1: SPINE_X,
          y1: Math.min(...mids),
          x2: SPINE_X,
          y2: Math.max(...mids),
          marker: false,
        })
        for (const item of placed) {
          segments.push({
            x1: SPINE_X,
            y1: mid(item.y),
            x2: CARD_X,
            y2: mid(item.y),
            marker: item.role === 'self' && callers.length > 0,
          })
        }
      }
      const downArrow =
        callees.length === 0
          ? null
          : { x: SPINE_X, y: (mid(selfY) + mid(calleeBase)) / 2 }

      return h('aside', { 'data-call-flow': 'true', style: paneStyle, onMouseLeave: leavePane }, [
        h(
          'div',
          {
            key: 'flow',
            style: { position: 'relative', height, width: CARD_X + CARD_W },
          },
          [
            h(
              'svg',
              {
                key: 'links',
                width: CARD_X + CARD_W,
                height,
                style: { position: 'absolute', left: 0, top: 0, pointerEvents: 'none' },
              },
              [
                placed.length < 2
                  ? null
                  : h(
                      'defs',
                      { key: 'defs' },
                      h(
                        'marker',
                        {
                          id: 'vf-flow-arrow',
                          markerWidth: 7,
                          markerHeight: 7,
                          refX: 6,
                          refY: 3.5,
                          orient: 'auto',
                        },
                        h('path', { d: 'M0,0 L7,3.5 L0,7 Z', fill: '#52525B' }),
                      ),
                    ),
                ...segments.map((segment, index) =>
                  h('line', {
                    key: `seg-${index}`,
                    x1: segment.x1,
                    y1: segment.y1,
                    x2: segment.x2,
                    y2: segment.y2,
                    stroke: '#52525B',
                    strokeWidth: 2,
                    markerEnd: segment.marker ? 'url(#vf-flow-arrow)' : undefined,
                  }),
                ),
                downArrow === null
                  ? null
                  : h('polygon', {
                      key: 'down',
                      points: `${downArrow.x},${downArrow.y + 5} ${downArrow.x - 4},${downArrow.y - 3} ${downArrow.x + 4},${downArrow.y - 3}`,
                      fill: '#52525B',
                    }),
              ],
            ),
            ...placed.map((item) => {
              const current = item.role === 'self'
              return h(
                'div',
                {
                  key: `${item.role}:${item.node.id}`,
                  onMouseEnter: () => props.onEnter(item.node),
                  onClick: () => props.onPick(item.node),
                  style: {
                    position: 'absolute',
                    left: CARD_X,
                    top: item.y,
                    width: CARD_W,
                    height: CARD_H,
                    boxSizing: 'border-box',
                    display: 'flex',
                    alignItems: 'center',
                    padding: '0 10px',
                    borderRadius: '8px',
                    cursor: 'pointer',
                    background: current ? '#F0FDFA' : '#F8FAFC',
                    border: `1px solid ${current ? '#0F766E' : '#E2E8F0'}`,
                    borderLeft: `3px solid ${current ? '#0F766E' : '#64748B'}`,
                    color: 'var(--dsw-alias-label-primary)',
                    fontSize: '12.5px',
                    lineHeight: 1.4,
                    overflow: 'hidden',
                  },
                },
                h(
                  'span',
                  {
                    style: {
                      display: 'block',
                      width: '100%',
                      overflow: 'hidden',
                      textOverflow: 'ellipsis',
                      whiteSpace: 'nowrap',
                    },
                  },
                  `${item.node.name} · ${item.node.line}`,
                ),
              )
            }),
          ],
        ),
        callers.length === 0 && callees.length === 0
          ? h(
              'p',
              { key: 'empty', style: { ...MUTED_STYLE, marginTop: '12px' } },
              '没有解析到直接调用',
            )
          : null,
      ])
    }

    /**
     * Render the Host's flat node list as a focusable map: a horizontal axis of
     * ancestors plus one column of siblings or children. Folders are derived on
     * the Client from each file's `/`-separated `anchor.file`.
     * A fixed pane on the right shows one function's direct callers and callees.
     * @param {{ nodes: Array<object>, edges?: Array<{ from: string, to: string }>, workspaceName?: string }} props
     */
    function NodeList(props) {
      const ROOT_ID = '__root__'
      const NODE_WIDTH = 240
      const NODE_HEIGHT = 36
      const COLUMN_GAP = 64
      const COLUMN_PITCH = NODE_WIDTH + COLUMN_GAP
      const ROW_GAP = 48
      const PAD = 4000

      const [view, setView] = React.useState({ focusId: ROOT_ID, expanded: false })
      const [hover, setHover] = React.useState(null)
      const containerRef = React.useRef(null)
      const focusRef = React.useRef(null)

      const FILE_COLORS = {
        script: { bg: '#FFFBEB', border: '#FDE68A', bar: '#A16207' },
        doc: { bg: '#EFF6FF', border: '#BFDBFE', bar: '#0969DA' },
        config: { bg: '#F5F3FF', border: '#DDD6FE', bar: '#6D28D9' },
        vcs: { bg: '#FFF7ED', border: '#FED7AA', bar: '#C2410C' },
      }
      const FOLDER_COLORS = { bg: '#F4F4F5', border: '#E4E4E7', bar: '#52525B' }
      const SYMBOL_COLORS = { bg: '#F8FAFC', border: '#E2E8F0', bar: '#64748B' }

      const sourceNodes = Array.isArray(props.nodes) ? props.nodes : []
      const workspaceName = typeof props.workspaceName === 'string' ? props.workspaceName : ''
      const root = {
        id: ROOT_ID,
        name: workspaceName.length > 0 ? workspaceName : 'root',
        kind: 'root',
        category: null,
        symbolKind: null,
        line: null,
        children: [],
      }
      const byId = new Map([[ROOT_ID, root]])
      const parentOf = new Map()
      const folderByPath = new Map()

      const ensureFolder = (segments) => {
        let node = root
        const path = []
        for (const segment of segments) {
          path.push(segment)
          const id = path.join('/')
          let folder = folderByPath.get(id)
          if (folder === undefined) {
            folder = {
              id,
              name: segment,
              kind: 'folder',
              category: null,
              symbolKind: null,
              line: null,
              children: [],
            }
            folderByPath.set(id, folder)
            byId.set(id, folder)
            parentOf.set(id, node.id)
            node.children.push(folder)
          }
          node = folder
        }
        return node
      }

      for (const node of sourceNodes) {
        if (node === null || typeof node !== 'object') continue
        if (node.kind !== 'file') continue
        if (node.parent !== null && node.parent !== undefined) continue

        const path =
          typeof node.anchor?.file === 'string'
            ? node.anchor.file
            : typeof node.id === 'string'
              ? node.id
              : ''
        const segments = path.split('/').filter((segment) => segment.length > 0)
        if (segments.length === 0) continue

        const fileName = segments.pop()
        const folder = ensureFolder(segments)
        const id = typeof node.id === 'string' ? node.id : path
        const file = {
          id,
          name:
            typeof node.title === 'string' && node.title.length > 0
              ? node.title
              : fileName,
          kind: 'file',
          category: typeof node.category === 'string' ? node.category : null,
          symbolKind: null,
          line: Number.isFinite(node.anchor?.line) ? node.anchor.line : 1,
          role: typeof node.role === 'string' ? node.role : '',
          children: [],
        }
        byId.set(id, file)
        parentOf.set(id, folder.id)
        folder.children.push(file)
      }

      for (const node of sourceNodes) {
        if (node === null || typeof node !== 'object') continue
        if (node.kind === 'file') continue
        if (node.parent === null || node.parent === undefined) continue
        const parent = byId.get(node.parent)
        if (parent === undefined || parent.kind !== 'file') continue

        const name = typeof node.name === 'string' ? node.name : ''
        const symbolKind = typeof node.kind === 'string' ? node.kind : ''
        const decl = typeof node.decl === 'string' ? node.decl : ''
        const line = Number.isFinite(node.anchor?.line) ? node.anchor.line : null
        if (name.length === 0 || symbolKind.length === 0 || decl.length === 0 || line === null) {
          continue
        }
        const id =
          typeof node.id === 'string' && node.id.length > 0
            ? node.id
            : `${parent.id}:${line}:${name}`
        if (byId.has(id)) continue
        const symbol = {
          id,
          name,
          kind: 'symbol',
          category: null,
          symbolKind,
          line,
          seq: Number.isFinite(node.seq) ? node.seq : line,
          file: typeof node.anchor?.file === 'string' ? node.anchor.file : parent.id,
          decl,
          doc: typeof node.doc === 'string' ? node.doc : '',
          children: [],
        }
        byId.set(id, symbol)
        parentOf.set(id, parent.id)
        parent.children.push(symbol)
      }

      const compareName = (left, right) =>
        left.name < right.name ? -1 : left.name > right.name ? 1 : 0

      const sortNode = (node) => {
        if (node.kind === 'symbol') return
        if (node.kind === 'file') {
          node.children.sort(
            (left, right) =>
              left.line - right.line || left.seq - right.seq || compareName(left, right),
          )
          return
        }
        const rank = (child) =>
          child.kind === 'folder' ? 0 : child.kind === 'file' ? 1 : 2
        node.children.sort(
          (left, right) => rank(left) - rank(right) || compareName(left, right),
        )
        for (const child of node.children) sortNode(child)
      }
      sortNode(root)

      const focus = byId.get(view.focusId) ?? root
      const axisPath = []
      const seen = new Set()
      let cursor = focus
      while (cursor !== undefined && cursor !== null && !seen.has(cursor.id)) {
        seen.add(cursor.id)
        axisPath.unshift(cursor)
        const parentId = parentOf.get(cursor.id)
        cursor = parentId === undefined ? null : byId.get(parentId) ?? null
      }

      let axisNodes
      let rightParent = null

      if (view.expanded) {
        axisNodes = axisPath
        rightParent = focus
      } else if (focus.id === ROOT_ID) {
        axisNodes = [root]
      } else {
        const parentId = parentOf.get(focus.id)
        const parent = parentId === undefined ? root : byId.get(parentId) ?? root
        axisNodes = axisPath.length > 1 ? axisPath.slice(0, -1) : [root]
        rightParent = parent
      }

      const columnNodes = rightParent === null ? [] : rightParent.children
      const positions = new Map()

      for (let index = 0; index < axisNodes.length; index += 1) {
        positions.set(axisNodes[index].id, {
          x: (index - (axisNodes.length - 1)) * COLUMN_PITCH,
          y: 0,
        })
      }

      if (rightParent !== null) {
        for (let index = 0; index < columnNodes.length; index += 1) {
          positions.set(columnNodes[index].id, {
            x: COLUMN_PITCH,
            y: (index - (columnNodes.length - 1) / 2) * ROW_GAP,
          })
        }
      }

      const lines = []
      for (let index = 1; index < axisNodes.length; index += 1) {
        const from = positions.get(axisNodes[index - 1].id)
        const to = positions.get(axisNodes[index].id)
        if (from !== undefined && to !== undefined) {
          lines.push({
            x1: from.x + NODE_WIDTH,
            y1: from.y + NODE_HEIGHT / 2,
            x2: to.x,
            y2: to.y + NODE_HEIGHT / 2,
          })
        }
      }

      if (rightParent !== null && columnNodes.length > 0) {
        const anchor = positions.get(rightParent.id)
        if (anchor !== undefined && columnNodes.length === 1) {
          const child = positions.get(columnNodes[0].id)
          if (child !== undefined) {
            lines.push({
              x1: anchor.x + NODE_WIDTH,
              y1: anchor.y + NODE_HEIGHT / 2,
              x2: child.x,
              y2: child.y + NODE_HEIGHT / 2,
            })
          }
        } else if (anchor !== undefined) {
          const midX = anchor.x + NODE_WIDTH + COLUMN_GAP / 2
          let minY = Infinity
          let maxY = -Infinity
          lines.push({
            x1: anchor.x + NODE_WIDTH,
            y1: anchor.y + NODE_HEIGHT / 2,
            x2: midX,
            y2: anchor.y + NODE_HEIGHT / 2,
          })
          for (const child of columnNodes) {
            const point = positions.get(child.id)
            if (point === undefined) continue
            const centerY = point.y + NODE_HEIGHT / 2
            minY = Math.min(minY, centerY)
            maxY = Math.max(maxY, centerY)
            lines.push({ x1: midX, y1: centerY, x2: point.x, y2: centerY })
          }
          if (minY !== Infinity) {
            lines.push({ x1: midX, y1: minY, x2: midX, y2: maxY })
          }
        }
      }

      const displayed = []
      const displayedIds = new Set()
      for (const node of axisNodes.concat(columnNodes)) {
        if (displayedIds.has(node.id)) continue
        displayedIds.add(node.id)
        displayed.push(node)
      }

      const colorsFor = (node) => {
        if (node.kind === 'root' || node.kind === 'folder') return FOLDER_COLORS
        if (node.kind === 'symbol') return SYMBOL_COLORS
        return FILE_COLORS[node.category] ?? FILE_COLORS.script
      }

      const labelFor = (node) =>
        node.kind === 'symbol'
          ? `${node.name} — ${node.symbolKind} — 第 ${node.line} 行`
          : node.name

      const placeHover = (node, event) => {
        try {
          const container = containerRef.current
          const target = event.currentTarget
          if (container === null || target === null) {
            setHover({ id: node.id, above: false })
            return
          }
          const bounds = container.getBoundingClientRect()
          const rect = target.getBoundingClientRect()
          setHover({ id: node.id, above: bounds.bottom - rect.bottom < 120 })
        } catch {
          setHover(null)
        }
      }

      const hoverText = (node) => {
        if (node.kind === 'symbol') {
          const lines = [`${node.symbolKind} ${node.name}`, `${node.file}:${node.line}`, node.decl]
          if (node.doc.length > 0) lines.push(node.doc)
          return lines.join('\n')
        }
        if (node.kind === 'file') {
          const lines = [node.id]
          if (node.role.length > 0) lines.push(node.role)
          return lines.join('\n')
        }
        return node.name
      }

      const handleNodeClick = (node) => {
        setHover(null)
        setView((current) => {
          const currentFocus = byId.get(current.focusId) ?? root
          if (node.id === currentFocus.id) {
            if (currentFocus.kind === 'symbol') {
              const parentId = parentOf.get(currentFocus.id)
              if (parentId !== undefined) return { focusId: parentId, expanded: true }
            }
            if (current.expanded) return { focusId: currentFocus.id, expanded: false }
            return { focusId: currentFocus.id, expanded: true }
          }

          let ancestorId = parentOf.get(currentFocus.id)
          while (ancestorId !== undefined) {
            if (ancestorId === node.id) return { focusId: node.id, expanded: false }
            ancestorId = parentOf.get(ancestorId)
          }

          let currentParent = null
          if (current.expanded) {
            currentParent = currentFocus
          } else if (currentFocus.id !== ROOT_ID) {
            const parentId = parentOf.get(currentFocus.id)
            currentParent = parentId === undefined ? null : byId.get(parentId) ?? null
          }

          if (
            currentParent !== null &&
            currentParent.children.some((child) => child.id === node.id)
          ) {
            if (node.kind === 'symbol') return { focusId: node.id, expanded: false }
            return { focusId: node.id, expanded: true }
          }

          return current
        })
      }

      React.useLayoutEffect(() => {
        const container = containerRef.current
        const element = focusRef.current
        if (container === null || element === null) return
        const containerRect = container.getBoundingClientRect()
        const focusRect = element.getBoundingClientRect()
        const showingSymbols = columnNodes.some((node) => node.kind === 'symbol')
        const columnRight = showingSymbols
          ? focus.kind === 'symbol'
            ? focusRect.right
            : focusRect.right + COLUMN_PITCH
          : null
        container.scrollLeft +=
          columnRight === null
            ? focusRect.left +
              focusRect.width / 2 -
              (containerRect.left + container.clientWidth / 2) +
              (columnNodes.length > 0 ? COLUMN_PITCH : 0)
            : columnRight - (containerRect.right - 24)
        container.scrollTop +=
          focusRect.top +
          focusRect.height / 2 -
          (containerRect.top + container.clientHeight / 2)
      }, [view.focusId, view.expanded])

      const hoverNode =
        hover === null ? null : displayed.find((node) => node.id === hover.id) ?? null
      const hoverPosition = hoverNode === null ? null : positions.get(hoverNode.id) ?? null
      const tooltipText =
        hoverNode === null || hoverPosition === null || hover.pane === true
          ? ''
          : hoverText(hoverNode)
      const fileSymbols = columnNodes.filter((node) => node.kind === 'symbol')
      const shownId =
        hoverNode !== null && hoverNode.kind === 'symbol'
          ? hoverNode.id
          : focus.kind === 'symbol'
            ? focus.id
            : null
      const shown =
        shownId === null ? null : fileSymbols.find((node) => node.id === shownId) ?? null
      const symbolById = new Map(fileSymbols.map((node) => [node.id, node]))
      const callers = []
      const callees = []
      if (shown !== null) {
        const seenCallers = new Set()
        const seenCallees = new Set()
        const sourceEdges = Array.isArray(props.edges) ? props.edges : []
        for (const edge of sourceEdges) {
          if (edge === null || typeof edge !== 'object') continue
          if (typeof edge.from !== 'string' || typeof edge.to !== 'string') continue
          if (!symbolById.has(edge.from) || !symbolById.has(edge.to) || edge.from === edge.to) {
            continue
          }
          if (edge.to === shown.id && !seenCallers.has(edge.from)) {
            seenCallers.add(edge.from)
            callers.push(symbolById.get(edge.from))
          } else if (edge.from === shown.id && !seenCallees.has(edge.to)) {
            seenCallees.add(edge.to)
            callees.push(symbolById.get(edge.to))
          }
        }
        const bySource = (left, right) =>
          left.line - right.line ||
          left.seq - right.seq ||
          (left.name < right.name ? -1 : left.name > right.name ? 1 : 0)
        callers.sort(bySource)
        callees.sort(bySource)
      }
      const focusAnchorId =
        focus.kind === 'symbol' ? focus.id : axisNodes[axisNodes.length - 1].id

      const canvas = h(
        'div',
        { style: { position: 'relative', width: PAD * 2, height: PAD * 2 } },
        [
          h(
            'svg',
            {
              key: 'links',
              width: PAD * 2,
              height: PAD * 2,
              style: { position: 'absolute', left: 0, top: 0, pointerEvents: 'none' },
            },
            lines.map((line, index) =>
              h('line', {
                key: `tree-${index}`,
                x1: PAD + line.x1,
                y1: PAD + line.y1,
                x2: PAD + line.x2,
                y2: PAD + line.y2,
                stroke: '#52525B',
                strokeWidth: 2,
              }),
            ),
          ),
          ...displayed.map((node) => {
            const position = positions.get(node.id) ?? { x: 0, y: 0 }
            const colors = colorsFor(node)
            const text = labelFor(node)
            const hoverable = node.kind === 'file' || node.kind === 'symbol'
            return h(
              'div',
              {
                key: node.id,
                ref: node.id === focusAnchorId ? focusRef : null,
                title: hoverable ? undefined : text,
                onMouseEnter: hoverable ? (event) => placeHover(node, event) : undefined,
                onMouseLeave: hoverable
                  ? (event) => {
                      const next = event.relatedTarget
                      const element =
                        next !== null && next.nodeType === 1
                          ? next
                          : next !== null && next.parentElement !== undefined
                            ? next.parentElement
                            : null
                      if (element !== null && element.closest('[data-call-flow]') !== null) return
                      setHover((current) =>
                        current !== null && current.pane !== true && current.id === node.id
                          ? null
                          : current,
                      )
                    }
                  : undefined,
                onClick: () => handleNodeClick(node),
                style: {
                  position: 'absolute',
                  left: PAD + position.x,
                  top: PAD + position.y,
                  width: NODE_WIDTH,
                  height: NODE_HEIGHT,
                  boxSizing: 'border-box',
                  display: 'flex',
                  alignItems: 'center',
                  background: colors.bg,
                  border: `1px solid ${node.kind === 'symbol' && shown !== null && node.id === shown.id ? '#0F766E' : colors.border}`,
                  borderLeft: `3px solid ${node.kind === 'symbol' && shown !== null && node.id === shown.id ? '#0F766E' : colors.bar}`,
                  borderRadius: '8px',
                  padding: '0 10px',
                  color:
                    node.kind === 'root' || node.kind === 'folder'
                      ? '#52525B'
                      : 'var(--dsw-alias-label-primary)',
                  fontSize: '12.5px',
                  lineHeight: 1.4,
                  cursor: 'pointer',
                  overflow: 'hidden',
                },
              },
              h(
                'span',
                {
                  style: {
                    display: 'block',
                    width: '100%',
                    overflow: 'hidden',
                    textOverflow: 'ellipsis',
                    whiteSpace: 'nowrap',
                  },
                },
                text,
              ),
            )
          }),
          tooltipText.length === 0 || hover === null || hoverPosition === null
            ? null
            : h(
                'div',
                {
                  key: 'hover',
                  style: {
                    position: 'absolute',
                    zIndex: 3,
                    left: PAD + hoverPosition.x,
                    top: hover.above
                      ? PAD + hoverPosition.y - 8
                      : PAD + hoverPosition.y + NODE_HEIGHT + 6,
                    transform: hover.above ? 'translateY(-100%)' : 'none',
                    boxSizing: 'border-box',
                    maxWidth: '420px',
                    padding: '8px 10px',
                    border: '1px solid var(--dsw-alias-border-l2)',
                    borderRadius: '8px',
                    background: 'var(--dsw-alias-bg-layer-1)',
                    color: 'var(--dsw-alias-label-primary)',
                    fontFamily: MONO_FONT,
                    fontSize: '12px',
                    lineHeight: 1.45,
                    whiteSpace: 'pre-wrap',
                    overflowWrap: 'anywhere',
                    pointerEvents: 'none',
                  },
                },
                tooltipText,
              ),
        ],
      )

      const focusNode = axisNodes[axisNodes.length - 1]
      const roleText =
        focusNode.kind === 'file' && focusNode.role.length > 0
          ? focusNode.category === 'script'
            ? `${focusNode.id} · ${focusNode.role}`
            : focusNode.role
          : ''

      const flowPane =
        fileSymbols.length === 0
          ? null
          : h(CallFlow, {
              key: 'flow',
              shown,
              callers,
              callees,
              onPick: handleNodeClick,
              onEnter: (node) => setHover({ id: node.id, above: false, pane: true }),
              onLeave: () => setHover(null),
            })

      return h('div', null, [
        h(
          'div',
          {
            key: 'map',
            style: {
              display: 'flex',
              height: '70vh',
              minHeight: '480px',
              marginTop: '24px',
              borderTop: '1px solid var(--dsw-alias-border-l1)',
            },
          },
          [
            h(
              'div',
              {
                key: 'canvas',
                ref: containerRef,
                style: {
                  position: 'relative',
                  flex: '1 1 auto',
                  minWidth: 0,
                  overflow: 'auto',
                },
              },
              canvas,
            ),
            flowPane,
          ],
        ),
        roleText.length > 0
          ? h(
              'p',
              {
                key: 'role',
                style: {
                  margin: '8px 0 0',
                  color: 'var(--dsw-alias-label-secondary)',
                  fontSize: '13px',
                  lineHeight: 1.5,
                  opacity: focusNode.category === 'script' ? 1 : 0.65,
                },
              },
              roleText,
            )
          : null,
      ])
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

        const workspaceName =
          state.status === 'ready' &&
          state.value !== null &&
          typeof state.value === 'object' &&
          state.value.bound === true &&
          typeof state.value.workspaceName === 'string' &&
          state.value.workspaceName.length > 0
            ? state.value.workspaceName
            : ''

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
          const edges = Array.isArray(value.edges) ? value.edges : []
          const nodeCount =
            typeof value.nodeCount === 'number' ? value.nodeCount : nodes.length

          const card = h(
            'div',
            { key: 'card', role: 'status', 'aria-live': 'polite', style: CARD_STYLE },
            [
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
                : null,
              value.truncated === true
                ? h(
                    'p',
                    { key: 'truncated', style: { ...MUTED_STYLE, marginTop: '12px' } },
                    'Showing the first 2000 files; scanning stopped at the limit.',
                  )
                : null,
            ],
          )

          body = h('div', { key: 'ready' }, [
            card,
            nodes.length === 0
              ? null
              : h(NodeList, {
                  key: `node-list-${attempt}`,
                  nodes,
                  edges,
                  workspaceName,
                }),
          ])
        }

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
