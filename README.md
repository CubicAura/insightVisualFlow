# insightVisualFlow

> **Status: scaffold only.** The repository name is reserved and the plugin is under active development.
> Nothing in here is usable yet.

A plugin for DSH (DeepSeek Harness) — *one-line description TBD*.

## What it will do

TBD. This section will be replaced with a short pitch (what problem it solves, who it is for)
plus a screenshot or short recording once the first working build exists.

## Status & roadmap

| Phase | Scope | Status |
| --- | --- | --- |
| M0 | Repository scaffold (README / .gitignore / package.json) | done |
| M1 | Minimal plugin that DSH can load | planned |
| M2 | Core feature implementation | planned |
| M3 | v0.1.0 public release + tag + Release notes | planned |

## Requirements

- DSH: TBD — the exact tested version will be pinned here once verified.
- Node.js: TBD.

A plugin-version ↔ DSH-version compatibility table will be added with the first release.

## Install

Not available yet. Commands will be documented here once the plugin can be loaded.

## Usage / Configuration

TBD.

## Development

```bash
# TODO: local setup, build and reload commands
```

Notes:

- `node_modules/`, build output and local secrets are git-ignored; do not force-add them.
- The plugin should only depend on DSH's public APIs (no patching of host internals).

## Repository layout

```
README.md        this file
.gitignore       ignore rules (dependencies, build output, secrets, logs)
package.json     package manifest — name/version/metadata only for now
```

## Naming

- Repository: `insightVisualFlow`
- npm package: `insight-visual-flow` — npm does not allow uppercase letters in package names.

## Contributing

The repository is private during development, so there is no public contribution flow yet.
Once it goes public, changes will go through fork + pull request.

## License

**TBD.** No license is granted yet and all rights are reserved.

A license (MIT or Apache-2.0) will be chosen and committed **before** the repository becomes public.
Until then, nobody may copy, modify or redistribute this code.

---

## 中文说明

- **定位**：一个 DSH 插件，具体能力待定稿（TODO）。
- **当前状态**：仅完成仓库占位（README / .gitignore / package.json），尚无可用代码，请勿依赖。
- **命名**：仓库名 `insightVisualFlow`；npm 包名使用小写连字符 `insight-visual-flow`（npm 不接受大写字母）。
- **许可证**：暂未确定，**公开前必须补齐**；在此之前默认保留所有权利，他人无权使用。
- **协作**：开发阶段为私有仓库，暂不接受外部 PR；转公开后走 fork + PR 流程。
- **版本**：当前 `0.0.0` 仅表示占位，首次可用发布将为 `v0.1.0`。
