# insightVisualFlow

> **Status: blueprint locked, implementation starting.** Nothing in here is usable yet.

A **project map** for DSH (DeepSeek Harness): semantic nodes bound to code anchors and conversation turns, so a human and an AI agent read the same cheap, honest model of the project.

Not a flowchart. A map — zoomable, searchable, anchored.

## What it does

- **Semantic map, not a file tree.** Nodes are capabilities and flow steps, not directories. A file path is just an anchor attribute of a node.
- **Three-way binding.** Every node points to the exact code it describes *and* to the conversation turn where it was decided. Both directions, no manual bookkeeping.
- **Structure is derived, decisions are kept.** The graph's shape is regenerated from code on every open (so it cannot rot); decisions — what was chosen, what was rejected, and why — are appended to a durable local store.
- **Human approves, agent proposes.** The agent may only write `status`, `risk`, `decision` and `evidence`. Structure changes come from the code or from you. Adopt or reject — that is the whole loop.

## Design principles

1. **The map must always be true.** A drifted map is worse than no map, because saving context inherently means verifying less. Stale nodes are marked, never hidden.
2. **Nothing the computer cannot re-derive is ever thrown away.** Decisions and intent are the only source of truth code cannot regenerate.
3. **Zero writes to your project.** Everything lives in the plugin's own local storage; exporting into your repo is an explicit action you take.

## Not in v0.1

Market/competitor intelligence, proactive "inspiration" suggestions, multi-user collaboration, cross-repo workspaces, precise non-TS/JS parsing, automatic refactor suggestions. See [docs/BLUEPRINT.md](docs/BLUEPRINT.md) §0.

## Status & roadmap

| Phase | Scope | Status |
| --- | --- | --- |
| M0 | Repository scaffold (README / .gitignore / package.json / blueprint) | done |
| M1 | Data model, TS graph builder, local store, anchor validation (blueprint W1) | planned |
| M2 | Map panel + node ↔ code ↔ conversation navigation (blueprint W2–W3) | planned |
| M3 | Write-back loop, session delta, `v0.1.0` release (blueprint W4) | planned |

Architecture lives in [docs/BLUEPRINT.md](docs/BLUEPRINT.md). If code and blueprint disagree, the blueprint is the bug report.

## Requirements

- DSH: TBD — the exact tested version will be pinned here once verified.
- Node.js: `^22.19.0 || >=24.0.0` (provisional; confirmed before the first release).

A plugin-version ↔ DSH-version compatibility table will be added with the first release.

## Install

Not available yet. Commands will be documented here once the plugin can be loaded.

Expect `dsh plugin add <package>` once the first build exists — the plugin ships a `cordis.patch.yml` and a Web client entry, following the standard DSH plugin layout.

## Usage / Configuration

TBD.

## Development

```bash
# TODO: local setup, build and reload commands
```

Notes:

- `node_modules/`, build output and local secrets are git-ignored; do not force-add them.
- The plugin only depends on DSH's public APIs — no patching of host internals.
- Local data is written to `$DSH_HOME/storages/visualflow/`, never into the project being developed.
- Before adding a feature, check it is not in the blueprint's non-goals list.

## Repository layout

```
README.md            this file
docs/BLUEPRINT.md    architecture, data model, MVP plan, open questions
package.json         package manifest — placeholder until the first build
.gitignore           ignore rules (dependencies, build output, secrets, logs)
```

## Naming

- Repository: `insightVisualFlow`
- npm package: `insight-visual-flow` — npm does not allow uppercase letters in package names.
- Positioning: call it a **project map**, never a "flowchart".

## Contributing

The repository is private during development, so there is no public contribution flow yet.
Once it goes public, changes will go through fork + pull request.

## License

**TBD.** No license is granted yet and all rights are reserved.

A license (MIT or Apache-2.0) will be chosen and committed **before** the repository becomes public.
Until then, nobody may copy, modify or redistribute this code.

---

## 中文说明

- **定位**：一个 DSH（DeepSeek Harness）插件，为项目提供一张**语义地图**——节点绑定到代码锚点和对话轮次，人和 AI 读同一份便宜且诚实的模型。
- **不是流程图**，是地图：可缩放、可搜索、有锚点、分层级（L0 大节点 → L1 子系统 → L2 流程步 → L3 代码单元）。
- **三位一体**：任意节点可直接定位到对应代码行，也可定位到做出该决定的对话轮次，双向皆可。
- **双源模型**：结构每次从代码重新推导（所以不会腐烂）；决策、否决理由、当时的限制写入本地沉淀区——这些信息代码里永远不存在。
- **人只做两件事**：采纳、否决。写入由 agent 完成，且只允许 `status / risk / decision / evidence` 四类字段。
- **零写入用户项目**：所有数据存在 `$DSH_HOME/storages/visualflow/`，需要进仓库时由你手动导出。
- **当前状态**：仅完成仓库占位与蓝图（[docs/BLUEPRINT.md](docs/BLUEPRINT.md)），尚无可用代码，请勿依赖。
- **v0.1 不做**：市场/竞品情报、主动灵感推荐、多人协作、跨仓库、非 TS/JS 精确解析。
- **命名**：仓库名 `insightVisualFlow`；npm 包名使用小写连字符 `insight-visual-flow`；对外称“项目地图”。
- **许可证**：暂未确定，**公开前必须补齐**；在此之前默认保留所有权利，他人无权使用。
- **协作**：开发阶段为私有仓库，暂不接受外部 PR；转公开后走 fork + PR 流程。
- **版本**：当前 `0.0.0` 仅表示占位，首次可用发布将为 `v0.1.0`。
