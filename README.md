# insightVisualFlow

> **Status: preview implementation.** The plugin scans the session cwd for source files and top-level exports and renders a read-only **Project Map (preview)** panel in the DSH Web UI. It is not a complete graph or decision store.

A **project map** for DSH (DeepSeek Harness): code-anchored nodes that a human and an AI agent can read from the same source of truth.

## Current behavior

- **Read-only scan** of the session cwd. If no session cwd is available, the Host falls back to `process.cwd()`.
- **File nodes**: every `.ts`, `.tsx`, `.js`, `.jsx`, `.mjs`, `.cjs` file becomes a node with a relative path anchor.
- **Symbol nodes**: top-level `export` declarations are scanned line by line:
  - `export function` / `export async function` → `kind: 'function'`
  - `export class` → `kind: 'class'`
  - `export const|let|var ... =` → `kind: 'const'`
  - `export default function|class` → `kind: 'function' | 'class'`
  - `export { ... }` re-export lists are skipped.
- **Flat node array** with `parent` expressing the file of each symbol; the panel renders files and indents their symbols.
- **Limits**: 2000 files, depth 8, 2000 directory entries, 200 symbols per file. A hit limit sets `truncated: true`.
- **Web panel**: `Project Map (preview)` in the left sidebar; rows for `project`, `source`, `session`, `nodes`; `Refresh`; loading/error/Retry states.
- **Command**: `/visualflow-ping` returns `pong`. `visualflow.ping` is only the stable `definitionId`; DSH 0.2.1-rc.5 does not accept dots in slash-command names.

## Not in this preview

- Graph layout, zoom/pan, or search.
- File watching, caching, or a persistent store.
- Conversation-turn binding, decisions/evidence editing, or write-back.
- Non-TS/JS parsing.

## Constraints

- Four plugin files, no build step, no third-party dependencies, no JSX.
- Only public DSH APIs; no patching of host internals.
- The scanner never writes to the project.

## Requirements

- DSH: `0.2.1-rc.5` (tested).
- Node.js: `^22.19.0 || >=24.0.0`.

## Install

Install the local plugin directory through Plugin Manager's `install_bundle` (directory: `C:\DSH\visualFlow`). The desktop profile records it as:

```json
"insight-visual-flow": "link:C:/DSH/visualFlow"
```

and adds `insight-visual-flow` to `dsh.profile.bundles`. Remove it with `remove_bundle`.

## Permissions

- The plugin only reads the session cwd and the contents of matching source files. It does not write to disk or make external network requests; the Web client only calls the local DSH `/api` transport.
- `/api/visualflow/status` is a public exact Fetch route. It returns `bound`, `source`, `sessionIdSeen`, the node list with relative anchors, and counts. It does not return the Host cwd or any absolute path.
- The command users can type is `/visualflow-ping`; `visualflow.ping` is only the `definitionId`.

## Known issues

- On DSH `0.2.1-rc.5`, `connection.rpc.handle` throws
  `cannot get property "webServer" without inject`. The current implementation keeps the custom-channel attempt and relies on the public `/api/visualflow/status` exact Fetch route as the fallback.

## Usage

1. Open the DSH Web GUI and click **Project Map (preview)** in the left sidebar.
2. The panel shows the current binding state, source, whether a non-empty `sessionId` reached the Host, and the node count.
3. File rows read `title — relative/path:line`; symbol rows are indented and read `name — kind — 第 N 行`.
4. Use **Refresh** to rescan. There is no configuration.
5. In the composer, `/visualflow-ping` returns `pong`.

## Development

- Runtime files: `package.json`, `cordis.patch.yml`, `lib/index.js`, `lib/client.js`.
- No build, no `node_modules`, no JSX.
- Syntax check:

```bash
node --check lib/index.js
node --check lib/client.js
```

- Install and reload through Plugin Manager.

## Repository layout

```text
package.json          plugin package manifest
cordis.patch.yml      bundle patch: id visualflow.panel
lib/index.js          Host half: RPC channel, status scan, ping command
lib/client.js         Web client half: panel, hierarchy, Refresh
README.md             this file
docs/BLUEPRINT.md     design notes (not a statement of implemented features)
.gitignore            ignore rules
```

## Naming

- Repository: `insightVisualFlow`
- npm package: `insight-visual-flow`
- Positioning: call it a **project map**, never a "flowchart".

## Contributing

This repository is private during development; there is no public contribution flow.

## License

**TBD.** No license is granted yet and all rights are reserved. Nobody may copy, modify, or redistribute this code.

---

## 中文说明

- **定位**：一个 DSH 插件，为项目提供只读的 **Project Map (preview)** 面板：文件节点和顶层导出符号都带相对代码锚点。
- **当前实现**：
  - 只读扫描会话 cwd；拿不到会话 cwd 时回退 Host 的 `process.cwd()`。
  - 文件节点：`.ts/.tsx/.js/.jsx/.mjs/.cjs`。
  - 符号节点：行首 `export function/class/const/let/var/default function|class`；`export { ... }` 跳过。
  - 上限：2000 文件、深度 8、单目录 2000 项、单文件 200 符号；超限标记 `truncated`。
  - 面板显示 `project / source / session / nodes`，文件行 `title — 文件:行`，符号行缩进显示 `name — kind — 第 N 行`。
- **不在本预览**：图布局、缩放/搜索、文件监听、缓存、决策存储、对话轮次绑定、非 TS/JS 解析。
- **要求**：DSH `0.2.1-rc.5`（实测）；Node `^22.19.0 || >=24.0.0`。
- **安装**：通过 Plugin Manager 的 `install_bundle` 安装本地目录 `C:\DSH\visualFlow`；desktop profile 记录为 `"insight-visual-flow": "link:C:/DSH/visualFlow"`，并加入 `dsh.profile.bundles`。用 `remove_bundle` 卸载。
- **权限**：只读扫描会话 cwd 和源文件内容，不写盘、不发起外部网络请求；Web 客户端只调用本地 DSH 的 `/api` 传输。`/api/visualflow/status` 是公开 exact Fetch 路由，返回 `bound/source/sessionIdSeen`、节点列表（仅相对锚点）和计数；不返回 Host cwd 或任何绝对路径。
- **命令**：实际命令是 `/visualflow-ping`；`visualflow.ping` 只是 `definitionId`。
- **已知问题**：DSH `0.2.1-rc.5` 上 `connection.rpc.handle` 抛
  `cannot get property "webServer" without inject`；当前依赖 `/api/visualflow/status` 兜底。
- **命名与许可**：仓库名 `insightVisualFlow`，npm 包名 `insight-visual-flow`；许可证仍为 **TBD**，在补齐前保留所有权利。
