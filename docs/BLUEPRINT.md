# insightVisualFlow 蓝图

> 版本 `0.1-draft` · 2026-11-07 · 状态:待评审
>
> **一句话**:一张本地存储的语义项目地图,把「节点 ↔ 对话 ↔ 代码锚点」三者绑起来,人只做批准与否决。

**读者指引**:第 2、3 节是地基,改这两节等于重做项目;第 4–6 节是实现,可以边做边改;第 8–9 节是进度与验收;第 11 节未验证项必须在第 1 周内清掉。

---

## 0. 定位与非目标

**定位**:DSH 插件。面向**不懂架构的 vibe coder**,提供一份人和 AI 共读的项目中间表示。

**非目标(v0.1 明确不做)**:

| 不做 | 原因 |
|---|---|
| 市场/大数据洞察、竞品情报 | 不可证伪、污染信任预算、是另一个产品(B6) |
| 主动生成"开发灵感"推荐 | v0.1 只做被动状态标记;主动推荐等图被信任之后 |
| 多人协作、PR 流程 | A1 选②,先自用再发布 |
| 跨仓库工作区 | 单项目足够验证假设 |
| 非 TS/JS 的精确解析 | A3 选③,降级为 `unverified` |
| 自动重构建议 | 有风险且不可验收 |
| 写用户项目目录一个字节 | A4 选②,零文件写入是硬承诺 |

---

## 1. 核心论点

四个痛点(上下文失控 / 架构失控 / 记忆有限 / 抽象难懂)是**同一个缺失**:项目没有一份人机共读的中间表示。

由此得到本项目唯一的技术命题:

> **图必须一直是真的。** 图一旦漂移,四个好处同时变成负资产——因为图的目的是省算力,而省算力天然意味着"少验证"。图越有用,AI 越信任它,烂图的杀伤力就越大。

所以**本项目不是画图项目,是让图持续为真的项目**。第 2 节的双源模型就是为此设计的。

---

## 2. 双源模型(地基)

图不是一个东西,是**两个来源**的连接视图:

```
               ┌─────────────────────────┐
   代码 ──────►│ 派生源 (derived)        │──┐
   (唯一真相)  │ 结构/边/锚点/语义摘要   │  │
               │ 可随时删除,重建无损     │  ├──► 图 (视图)
               └─────────────────────────┘  │
               ┌─────────────────────────┐  │
   人 + agent ►│ 沉淀源 (store)          │──┘
   (唯一来源)  │ 决策/intent/变更历史    │
               │ 不可再生,删除即永久损失 │
               └─────────────────────────┘
```

**一句话规则:结构永远重新生成,决策永久沉淀。**

推论(必须写进代码注释):

- 派生源可以有损、可以过期、可以重建 → 允许激进缓存
- 沉淀源只能追加 → 任何"清理"都要二次确认
- 跨会话恢复能力**全部来自沉淀源**;派生源只负责"现在是什么样"

### 2.1 缓存 vs 资产:同目录,不同寿命

| 区 | 可删? | 丢了怎么办 | 备份 |
|---|---|---|---|
| `graph/` 派生 | 随时 | 重新解析,几秒 | 不需要 |
| `links/` 派生 | 随时 | 重扫 sessions,较慢 | 不需要 |
| `store/` 沉淀 | **绝不** | **永久损失** | 滚动快照 20 份 |
| `snapshots/` | 保留 20 份滚动 | — | — |

这就是 A4 选②后的完整答案:**② 只影响派生源;沉淀源仍需快照兜底。**

---

## 3. 数据模型

### 3.1 Node

```ts
type NodeKind = 'capability' | 'step' | 'module' | 'contract' | 'external'
type Lifecycle = 'planned' | 'active' | 'deprecated' | 'archived'
type Freshness = 'ok' | 'stale' | 'broken' | 'orphaned' | 'unverified'

interface Node {
  id: string              // 不可变。见 3.2 身份规则
  kind: NodeKind
  title: string           // 显示名,可变,UI 不得作为键
  identityKey: string     // 稳定身份,见 3.2
  lifecycle: Lifecycle
  level: 0 | 1 | 2 | 3    // L0 大节点 / L1 子系统 / L2 流程步 / L3 代码单元
  parentId?: string       // 层级边(contains)的冗余,便于树形渲染
  intent: string          // 为什么存在。人的语言,来自 store
  anchors: Anchor[]       // 代码锚点。planned 节点可为空
  freshness: Freshness
  freshnessAt: number     // 上次校验时间
  risk?: 'none' | 'watch' | 'blocked'   // agent 可回写
  tags: string[]
}
```

**`lifecycle: 'planned'` 是表达"将发生"的唯一方式**——它没有锚点、不参与校验,用来装"计划中的模块 / 待实现的方案"。纯派生图无法表达这一侧,而"接下来的发展"恰在这一侧。

### 3.2 Anchor 与身份规则

```ts
interface Anchor {
  file: string          // 相对仓库根路径,统一 / 分隔
  symbol?: string       // 限定名,如 'AuthService.login'
  start?: number        // 1-based
  end?: number
  contentHash?: string  // 锚定内容的 sha1,用于漂移检测
}
```

**身份 = `sha1(kind + '|' + packageName + '|' + symbolQualifiedName)` 取前 12 位。**

- 身份**不含文件路径** → 文件移动/改名不改变身份(这正是 A2"文件路径只是锚点属性"的落地)
- 显示名 `title` 由 LLM 生成,**可变**,不参与引用 → 解决每次重建命名抖动
- 符号被改名 = 语义上确实变成了另一个东西 → 允许新 id,旧节点转 `orphaned`

**漂移检测**:每次生成比对 `contentHash`

| 状况 | freshness | 处理 |
|---|---|---|
| 符号存在 + hash 匹配 | `ok` | — |
| 符号存在 + hash 不匹配 | `stale` | 标记,触发语义增量重写 |
| 符号或文件不存在 | `broken` | 保留节点,标记断链,不删 |
| 连续 2 次生成未出现 | `orphaned` | 保留,提示归档,**不自动删** |
| 非 TS/JS 或无锚点 | `unverified` | 不参与指标,UI 弱化显示 |

### 3.3 Edge

```ts
interface Edge {
  from: string; to: string
  kind: 'calls' | 'depends' | 'flows' | 'contains' | 'guards' | 'emits'
  source: 'derived' | 'asserted'
  confidence: 'high' | 'low'   // low = 静态分析推断(如字符串路径)
}
```

规则:**`derived` 边每次重建;`asserted` 边永久保留**。断言边用于补静态分析的盲区(动态 dispatch、DI、事件总线),必须由人或 agent 显式声明来源。

### 3.4 Decision(沉淀源的核心)

```ts
interface Decision {
  id: string
  nodeId: string
  at: number
  title: string
  choice: string           // 选了什么
  alternatives: string[]   // 否决了什么 ← 代码里永远没有这个
  rationale: string        // 为什么
  constraints: string[]    // 当时的限制(deadline/技术债/外部依赖)
  consequences?: string
  status: 'adopted' | 'rejected' | 'superseded' | 'provisional'
  supersedes?: string
  author: 'human' | 'agent'
  approvedBy?: 'human'     // 只有人能批准
}
```

**只追加,不修改。** 改变主意 = 新 decision + 旧 decision 置 `superseded`。

这一张表就是"痛点 2(架构失控)+ 痛点 3(记忆有限)"的答案:维护失控的根因不是看不懂结构,是**没有人记录"为什么这么选"和"当时否决了什么"**。

### 3.5 变更日志:不是文档,是事件流

```ts
interface NodeChange {
  at: number; nodeId: string
  field: 'status' | 'risk' | 'decision' | 'evidence' | 'intent' | 'lifecycle'
  from?: string; to: string
  actor: 'human' | 'agent'; sessionId?: string; turn?: number
  why?: string
}
```

- **存在位置是 `store/changes.jsonl`,不是独立文档**
- **默认读者是 agent**(B7):新会话开始时只读"自上次会话以来的 delta",而不是全文
- 人类时间线是同一份数据的第二个视图,不额外维护

### 3.6 Pointer(对话绑定)

```ts
interface Pointer {
  nodeId: string
  sessionId: string
  turn: number        // DSH 的 data-chat-turn 单调序号
  createdAt: number
  note?: string
}
```

**只存指针,不复制对话原文。** 原文以 DSH 自己的 sessions 为准(A4 第 5 条)。

### 3.7 不变量(invariant,可用测试断言)

1. 删除 `graph/` 后重建,`store/` 内容与节点身份**完全不变**
2. `store/` 中任何数据不得以派生数据为唯一载体
3. Decision 只能追加;修改必须走 supersede
4. 无锚点节点必须显式 `lifecycle: 'planned'`
5. UI 与索引不得以 `title` 为键,只能用 `id`
6. 插件对用户项目目录**零写入**
7. 新节点不得移动既有节点的布局坐标

---

## 4. 生成管线

### 4.1 三个触发时机,两种成本

| 时机 | 做什么 | 目标耗时 |
|---|---|---|
| 打开项目 | 静态解析 + 增量比对,**不调 LLM** | 缓存命中 <2s;冷启动 <15s |
| 任务开始 | 读取目标区域节点的 L2 语义(命中缓存则零成本) | <1s |
| 任务结束 | 增量重解析 + 受影响节点语义重写 + 回写检查 | <5s(无 LLM)/<15s(有) |

### 4.2 首次生成(一次性贵)

1. 静态解析(TS Compiler API 或 tree-sitter):import 图、导出符号、文件行数
2. 聚合 L0/L1(按目录 + 入口点 + package 边界),**不调 LLM**
3. 按 L1 子系统分块,一次性批处理生成 L2 语义(每块输出 ≤8k tokens)
4. 落 `graph/`,写 `meta.json`(解析器版本、耗时、覆盖率)

### 4.3 增量(之后几乎免费)

```
file mtime 变 → hash 变 → 重新解析该文件
     ↓
受影响节点集(anchor.file 命中)
     ↓
仅这些节点重算语义摘要(带前一次 title 作为提示,抑制抖动)
     ↓
更新 anchors / contentHash / freshness
```

**绝不为"打开项目"做全量 LLM 重读**——那是最贵成本,与"少算力"的初衷直接矛盾。

### 4.4 新鲜度指标(可测量,写进 CI 式检查)

| 指标 | 定义 | 目标 |
|---|---|---|
| 锚点可解析率 | `ok / (ok+stale+broken)` | ≥95% |
| 覆盖率 | 最近 20 次改动涉及的文件,落在某节点锚点内的比例 | ≥80% |
| 结构漂移 | 新增顶层入口进图的延迟 | ≤1 次生成 |
| 粒度告警 | 单节点 >20 文件 或 >2000 行 | 0 个 |

超过阈值 → 相关节点降级显示为「未校验」,并在给 agent 的上下文里明示"以下节点未通过校验,以代码为准"。

---

## 5. 三位一体

### 5.1 图 → 代码

锚点渲染为 `path:line` 链接,复用 GUI 已有文件跳转能力。成本最低,先做。

### 5.2 图 → 对话

在 `[data-slot="conversation.session"]` 内按 `[data-chat-turn="N"]` 定位并高亮;跨会话则先切会话再定位。该能力已在现有第三方插件中被验证可用。

### 5.3 对话 → 图

通过 `inputTriggers` 注册 `@` 芯片,插入 `node:<id>` 引用;或复用引用机制把节点摘要塞进 composer(`sessions.binding(sessionId)`)。

### 5.4 图 → agent(唯一有架构风险的环节)

**首选**:插件向 agent 注册只读查询工具(`vf.node(id)` / `vf.search(q)` / `vf.delta()`),输出严格限 20 行以内。

**回退(不依赖任何未公开 API)**:插件自带 CLI + 一个 skill 文件,skill 教 agent 何时以及如何调用 `vf` 命令。agent 本来就允许执行 shell,这条路径今天就能走通。

> 回退方案的存在,使"低算力读取"**不必等工具注册 API**。这是 W3 的保底。

---

## 6. 回写闭环(人在环)

```
agent 干活 → CLI 回写(仅 3 类字段)
                 ↓
         pending 待批准队列
                 ↓
      人:采纳 / 否决 / 改写理由
                 ↓
   store/ 追加 → 图更新 → 下次会话 delta 可见
```

**回写白名单(A5 定案)**:

| 允许 | 不允许 |
|---|---|
| `status`(ok/stale/broken) | 新增/删除节点 |
| `risk`(watch/blocked) | 修改边 |
| `decision`(status=provisional) | 修改布局 |
| `evidence`(测试/日志/链接) | 改 `intent`(人专属) |

**人就两个动作:采纳、否决。** 这是"最大程度发挥人的主体性"的具体形态——不是让人画图,是让人做判断。

---

## 7. 存储布局(全本地)

```
$DSH_HOME/storages/visualflow/
  projects.json                  # projectId -> realpath 映射
  <projectId>/                   # id = sha1(realpath).slice(0,16)
    graph/                       # 派生,可删
      nodes.json  edges.json  fileindex.json  meta.json
    links/                       # 派生,可删(重建需扫 sessions)
      conversations.jsonl
    store/                       # 沉淀,不可再生
      decisions.jsonl  intent.jsonl  changes.jsonl
    snapshots/                   # store 滚动快照,保留 20 份
      store-<ts>.jsonl
    export/                      # 用户手动导出
      <project>-map-<date>.vf.json
```

- 全部为 **JSONL 追加写**,diff 友好、崩溃安全、导出即复制
- 导出格式带 `schemaVersion`,一经发布保证向后兼容:旧快照新版本必须能读
- `store/` 与 `export/` 的 schema 是**对外契约**;`graph/` 与 `links/` 是私有缓存,可任意改

---

## 8. MVP:4 周

| 周 | 主题 | 交付 | Gate(过不了就砍范围) |
|---|---|---|---|
| W1 | 地基 | 数据模型 + TS 派生器 + store + 锚点校验 + `vf map/check` CLI | 在 visualFlow 自己仓库上产出可读 map,锚点可解析率 >90% |
| W2 | 看见 | Web 面板(L0/L1)+ 代码跳转 + 搜索(节点名/锚点)+ 新鲜度徽标 | 一屏内定位任意模块,点进去落在正确行 |
| W3 | 连起来 | 对话索引 + 节点→turn 跳转 + `@node` 芯片 + agent 读取通道(工具或 CLI+skill) | 一次会话里图↔对话双向引用不断链 |
| W4 | 闭环 | 3 类回写 + 待批准 UI + 会话 delta + 自举 | 用它开发它自己,完成一个真实小需求,全程不开笔记软件 |

**W1 必须清掉的未知项见第 11 节。** 未知项影响架构时,先做 1 天 spike,不猜。

---

## 9. 验收(D 已定)

**主标准:连续 10 个工作日每天用它开发它自己,不弃用。**

辅助指标:

| 指标 | 现状基线 | 目标 |
|---|---|---|
| 新会话恢复上下文所需轮数 | 待测 | ≤1 轮(agent 自己说出"上次做到哪") |
| 人复述背景的次数 | 每会话都有 | 趋近 0 |
| 同节点推翻重做次数 | 待测 | 下降 |
| 打开项目到能看图 | — | <2s(缓存命中) |
| 锚点可解析率 | — | ≥95% |

> 不要用"省了多少 token"当主指标:图本身也耗 token,真正的收益是**不重复推导**和**精确定位**。

---

## 10. 已知取舍

1. **无 git 版本**(A4②):换机器、换 clone、多人协作都没有默认解,只能靠手动导出 + 20 份快照。这是明确接受的成本。
2. **只精做 TS/JS**:其他语言 `unverified`,不参与指标;跨语言项目体验会明显差。
3. **静态解析有盲区**:动态 dispatch、DI、事件总线、字符串路径 → 边会缺。用 `asserted` 边补,不假装完整。
4. **语义描述可能残留过时**:靠 `stale` 标记暴露,不承诺正确——图的作用是"快速定位",不是"权威文档"。
5. **决策质量依赖 agent 是否愿意写**:靠任务结束检查清单强制,不靠自觉。
6. **巨型模块会退化**:单节点过大会退化成"看代码",用粒度告警提醒拆分,不自动拆。

---

## 11. 风险与必须验证的未知项

### 必须在 W1 内验证(1 天 spike 即可,影响架构)

| # | 问题 | 影响 | 回退 |
|---|---|---|---|
| Q1 | 插件能否向 agent 注册工具? | 决定"低算力"能否原生落地 | CLI + skill |
| Q2 | 能否在会话启动时注入上下文? | 决定 agent 是否自动知道图存在 | skill 说明 + 人指引 |
| Q3 | client 能否常驻侧栏/独立面板? | 决定 UI 形态 | 已知能拼 DOM slot(有先例) |
| Q4 | `session.v4.jsonl.zstd` 格式是否稳定可用? | 决定对话索引能否离线重建 | 退化为仅当前会话 DOM 抓取 |
| Q5 | Node 运行时 zstd 解压是否可用? | 影响 Q4 成本 | 走 Q4 回退 |

### 主要风险

| 风险 | 缓解 |
|---|---|
| **图被信任但错了**(最大) | 新鲜度徽标强制常显;给 agent 的上下文永远附带"未校验以代码为准" |
| 范围膨胀 | 第 0 节非目标清单 + 每周 Gate |
| 派生器在真实项目上不够准 | 先用 visualFlow 自己 + 2 个真实项目试,不追求通用 |
| 人手画图导致弃用 | 结构全自动,人只批准/否决 |

---

## 12. 决策台账(ADR 摘要)

| 编号 | 决策 | 结论 |
|---|---|---|
| A1 | 第一个用户 / 宿主 | 对外发布,但只做 DSH;交互自用级简化,数据格式按发布标准 |
| A2 | 节点是什么 | 语义单元为主,文件路径仅为锚点属性 |
| A3 | 语言覆盖 | TS/JS 精做,其余降级 `unverified` |
| A4 | 存哪 | 全留本地,零写入用户项目;导出由用户手动发起 |
| A5 | MVP 范围 | 含回写闭环,仅限 status/risk/decision/evidence 四类 |
| B6 | 市场大数据 | 完全移除,不留字段不留钩子 |
| B7 | 日志读者 | agent 优先,人类时间线为副产物 |
| B8 | 命名 | 仓库名不变;对外称"项目地图" |
| D | 成功标准 | 4 周自举 + 连续 10 个工作日每天使用 |
| E1 | 图与代码的关系 | 结构重新生成,决策永久沉淀(双源模型) |
| E2 | 语义层维护 | 首次生成 + 按改动增量更新 |
| E3 | 快照范围 | 只快照 `store/`,不快照结构 |

---

*本文件随实现更新;每次修订在文末追加一行变更记录,不改写历史。*
