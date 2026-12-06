import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { test } from 'node:test'
import vm from 'node:vm'

const PITCH = 240 + 64
const WIDTH = 240
const ROW = 48

const clientSource = await readFile(new URL('../lib/client.js', import.meta.url), 'utf8')
const startMarker = '// map-rules:start'
const endMarker = '// map-rules:end'
const start = clientSource.indexOf(startMarker)
const end = clientSource.indexOf(endMarker)
assert.notEqual(start, -1, 'map-rules:start marker is required')
assert.notEqual(end, -1, 'map-rules:end marker is required')

const snippet = clientSource.slice(clientSource.indexOf('\n', start) + 1, end)
const script = new vm.Script(
  `(function () {\n${snippet}\nreturn { buildTree, layout, reduceClick, cameraPitch }\n})()`,
)
const { buildTree, layout, reduceClick, cameraPitch } = script.runInNewContext({})

function mulberry32(seed) {
  let state = seed >>> 0
  return function random() {
    state = (state + 0x6d2b79f5) >>> 0
    let value = state
    value = Math.imul(value ^ (value >>> 15), value | 1)
    value ^= value + Math.imul(value ^ (value >>> 7), value | 61)
    return ((value ^ (value >>> 14)) >>> 0) / 4294967296
  }
}

const CATEGORIES = ['script', 'doc', 'config', 'vcs']
const SYMBOL_KINDS = ['function', 'class', 'const']

function makeSourceNodes(random, treeIndex) {
  const directories = ['']
  const folderCount = Math.floor(random() * 7)
  for (let index = 0; index < folderCount; index += 1) {
    const parent = directories[Math.floor(random() * directories.length)]
    const name = `d${treeIndex}_${index}`
    directories.push(parent.length === 0 ? name : `${parent}/${name}`)
  }

  const nodes = []
  let fileSequence = 0
  let symbolSequence = 0

  for (const directory of directories) {
    const fileCount = 1 + Math.floor(random() * 4)
    for (let fileIndex = 0; fileIndex < fileCount; fileIndex += 1) {
      const fileName = `f${fileSequence}.js`
      fileSequence += 1
      const id = directory.length === 0 ? fileName : `${directory}/${fileName}`
      nodes.push({
        id,
        title: fileName,
        kind: 'file',
        anchor: { file: id, line: 1 },
        parent: null,
        status: 'unknown',
        category: CATEGORIES[Math.floor(random() * CATEGORIES.length)],
      })

      const symbolCount = Math.floor(random() * 4)
      for (let symbolIndex = 0; symbolIndex < symbolCount; symbolIndex += 1) {
        const name = `s${symbolSequence}`
        symbolSequence += 1
        nodes.push({
          id: `${id}#${name}`,
          name,
          kind: SYMBOL_KINDS[Math.floor(random() * SYMBOL_KINDS.length)],
          anchor: { file: id, line: 1 + Math.floor(random() * 80) },
          parent: id,
          status: 'unknown',
        })
      }
    }
  }

  return nodes
}

function makeMasterTrees() {
  const trees = []
  for (let index = 0; index < 40; index += 1) {
    const random = mulberry32(0x9e3779b9 + index * 0x85ebca6b)
    const nodes = makeSourceNodes(random, index)
    const workspaceName = index % 3 === 0 ? '' : `ws-${index}`
    trees.push({
      tree: buildTree(nodes, workspaceName),
      workspaceName,
    })
  }
  return trees
}

const masterTrees = makeMasterTrees()

test('folder ids, root reachability, and axis geometry', () => {
  for (const entry of masterTrees) {
    const { tree, workspaceName } = entry
    assert.equal(tree.root.id, '__root__')
    assert.equal(tree.root.name, workspaceName.length > 0 ? workspaceName : 'root')

    for (const node of tree.byId.values()) {
      if (node.kind !== 'folder') continue
      assert.equal(tree.byId.get(node.id), node)

      let cursor = node
      const seen = new Set()
      while (cursor.id !== '__root__') {
        assert.equal(seen.has(cursor.id), false, 'folder parent chain must not cycle')
        seen.add(cursor.id)
        const parentId = tree.parentOf.get(cursor.id)
        assert.notEqual(parentId, undefined, `folder ${cursor.id} needs a parent`)
        cursor = tree.byId.get(parentId)
        assert.ok(cursor, `folder ${node.id} must reach __root__`)
      }
      assert.equal(cursor.id, '__root__')
    }

    const openedRoot = layout(tree, '__root__', true)
    const rootPosition = openedRoot.positions.get('__root__')
    assert.ok(rootPosition)
    for (const child of tree.root.children) {
      const position = openedRoot.positions.get(child.id)
      assert.ok(position)
      assert.equal(position.x, rootPosition.x + PITCH)
      assert.ok(position.x >= rootPosition.x + WIDTH)
    }

    for (const node of tree.byId.values()) {
      const result = layout(tree, node.id, true)
      for (let index = 1; index < result.axisNodes.length; index += 1) {
        const previous = result.positions.get(result.axisNodes[index - 1].id)
        const current = result.positions.get(result.axisNodes[index].id)
        assert.ok(previous)
        assert.ok(current)
        assert.equal(current.x - previous.x, PITCH)
      }
    }
  }
})

test('click reduction and camera pitch', () => {
  for (const { tree } of masterTrees) {
    for (const node of tree.byId.values()) {
      const expandedView = { focusId: node.id, expanded: true }
      const collapsed = reduceClick(tree, expandedView, node)
      assert.equal(collapsed.focusId, node.id)
      assert.equal(collapsed.expanded, false)

      const opened = reduceClick(tree, { focusId: node.id, expanded: false }, node)
      assert.equal(opened.focusId, node.id)
      assert.equal(opened.expanded, true)

      if (node.children.length > 0) {
        for (const child of node.children) {
          const next = reduceClick(tree, expandedView, child)
          assert.equal(next.focusId, child.id)
          assert.equal(next.expanded, true)
        }
        assert.equal(cameraPitch(layout(tree, node.id, true)), PITCH)
      } else {
        assert.equal(cameraPitch(layout(tree, node.id, true)), 0)
      }
    }
  }
})

test('opened anchor column equals the returned parent column', () => {
  for (const { tree } of masterTrees) {
    for (const parent of tree.byId.values()) {
      if (parent.children.length === 0) continue

      const opened = layout(tree, parent.id, true)
      assert.equal(opened.anchor.id, parent.id)
      assert.equal(opened.columnNodes.length, parent.children.length)
      assert.equal(cameraPitch(opened), PITCH)

      for (const child of parent.children) {
        const returned = layout(tree, child.id, false)
        assert.equal(returned.anchor.id, parent.id)
        assert.equal(returned.columnNodes.length, parent.children.length)
        assert.equal(cameraPitch(returned), PITCH)

        for (let index = 0; index < parent.children.length; index += 1) {
          const sibling = parent.children[index]
          const openedPosition = opened.positions.get(sibling.id)
          const returnedPosition = returned.positions.get(sibling.id)
          assert.ok(openedPosition)
          assert.ok(returnedPosition)
          assert.equal(openedPosition.x, PITCH)
          assert.equal(returnedPosition.x, PITCH)
          const y = (index - (parent.children.length - 1) / 2) * ROW
          assert.equal(openedPosition.y, y)
          assert.equal(returnedPosition.y, y)
        }
      }
    }
  }
})
