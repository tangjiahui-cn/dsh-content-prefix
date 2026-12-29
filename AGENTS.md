# AGENTS.md

面向在本仓库工作的编码 agent。用户可见功能、使用说明和已知取舍见 [README.md](./README.md)；行为规格见 [content-prefix spec](./openspec/specs/content-prefix/spec.md)。

## 项目概况

- 独立的 DeepSeek Harness（DSH）插件包：`dsh-content-prefix`，插件 row id 为 `content-prefix`，界面名「对话前缀」。
- Host 与 Client 都是原生 JavaScript；没有 TypeScript、打包器或构建产物。Host 使用普通 ESM，Client 是 `window.__ModuleLoader__.load` 的惰性模块工厂，界面用 `React.createElement`（无 JSX）。
- Host 入口 `index.js`：打开 `content_prefix` storageDomain（version 1），注册 `agent/pre-step` 和鉴权路由。
- Client 入口 `client.js`：注册输入框图标、选择浮层、设置分区、历史消息 renderer 与 `UiConversation.userText` matcher。
- 状态以 Host 为准：预置、会话选择和显示偏好经 `ctx.storageDomain` 持久化；Client 通过同源 `/plugins/dsh-content-prefix/state`、`/plugins/dsh-content-prefix/mutate` 读写，不使用 localStorage。

## 文件地图

| 路径 | 职责 |
| --- | --- |
| `index.js` | Host 入口：storageDomain、pre-step、鉴权路由注册 |
| `lib/core.js` | 纯规则：字段校验、标记解析、注入文本、作用域与排序、弹窗尺寸常量与归一化 |
| `lib/host.js` | storage schema、Host 数据模型、操作串行化、pre-step waterfall |
| `lib/api.js` | same-origin JSON 路由 |
| `client.js` | 所有 Client UI、Client store、slot renderer、CSS 模板字符串 |
| `tests/core.test.mjs` | 纯规则测试 |
| `tests/host.test.mjs` | Host 数据模型、路由、pre-step 测试 |
| `tests/client.test.mjs` | Client contract 测试 |
| `tests/ui.test.mjs` | `react-test-renderer` UI 测试、部分 CSS/source 断言 |
| `openspec/specs/content-prefix/spec.md` | 主规格 |
| `openspec/changes/archive/` | 已归档变更（历史参考，不是活跃规格） |
| `index.json` | Discover 插件市场索引（format 1）：插件元数据与已发布版本 |
| `locale/` | 中文 / 英文插件元数据 |

## 环境与命令

开发环境以 Volta 和 `.nvmrc` 固定在 Node `24.21.0`、pnpm `11.26.0`；已核对的 DSH 版本是 `0.3.0-rc.5` 与 `0.4.0-rc.1`，`engines.dsh` 需同时兼容两者。

```sh
pnpm check                         # 仅 node --check 语法检查
pnpm test                          # node --test tests/*.test.mjs
node --test tests/ui.test.mjs      # 只跑某一组
node --test --test-name-pattern="设置页" tests/ui.test.mjs
openspec validate --all --strict   # 改动规格/归档文档后
```

- 没有 dev server、watch 或 build 命令。不要为本仓库引入 bundler、TypeScript 或新的运行时依赖。
- 修改后至少运行 `pnpm check && pnpm test`。`pnpm check` 不做 lint 或格式化。
- UI 测试依赖 `react-test-renderer`、`vm` sandbox 和源码正则断言，不是真实浏览器测试。视觉/交互结论需要人工在 DSH 中确认。

## 必须保持的契约

- **消息标记是协议的一部分**：固定 `<dsh-content-prefix-v1>…</dsh-content-prefix-v1>`，前缀块与原文之间固定空两行；全局按 `order` 在前，项目在后。不要改标记文本、全局/项目顺序或分隔符；value 不裁剪、不转义，只拒绝其中包含完整开闭标记。
- **注入只发生在 `agent/pre-step`**：先 `next()`；只改写本轮认领、`source.kind === 'user'` 消息的第一个文本块，并保留 `decision` 的其他字段（如 `startsRequestSeries`）。不要给历史消息重复注入，也不要保存「已注入消息 ID」。
- **显示只改渲染**：`userText` matcher 只在原文 offset 0 匹配完整标记对；`conversation.user.text.node` 的 `content-prefix` renderer 只读节点数据。不得改写消息原文、字符偏移、模型输入或复制文本。显示模式默认 `collapsed`，另一种是 `original`。
- **状态由 Host 持久化**：`content_prefix` 领域 version 1。全局记录含 `displayMode`、`badgeStyle`、`popoverHeight`、`popoverWidth`；后两者默认分别为 500、338，合法范围分别为 200–800、260–800；`badgeStyle` 为 `solid` / `outline` / `none`，默认 `solid`，旧记录缺字段时按 `solid` 兼容。预置的 `defaultSelected` 是可选布尔字段，旧记录缺失时按 `false` 兼容。旧记录缺少某个新字段时按默认值兼容，不要把 schema 改成必填导致旧数据打不开。允许的操作见 `lib/host.js` 的 `applyOperation`；Host 写操作经 `serialized` 排队，Client 只提交单字段、单 ID 或按会话全选的操作。
- **新对话默认勾选**：默认选择只作用于普通（`origin` 为空且 `isSeeded !== true`）的空白会话；Host 在内存中跟踪空白会话，首次用户消息经 `agent/pre-step` 固化到会话选择，手动 `setSelected` 也转为显式选择。不要把它实现成所有无选择记录的旧会话都套默认。
- **尺寸设置与拖拽**：设置页的宽高修改仅在下次打开弹窗时生效（`ui.open` 时快照到 `ui` store 的 `popoverHeight` / `popoverWidth`）；弹窗上的拖拽用 `ui.setPopoverSize` 立即预览，抬起后调用 Host 的 `setPopoverSize` 持久化。锚点定位由 `useAnchoredPopoverPosition` 的 rAF 测量驱动，拖拽区域是顶部、右侧和右上角。
- **鉴权**：state/mutate 路由保持 `auth: 'required'` 和同源读取；不要把权威数据迁到 localStorage。
- **常量有副本**：`client.js` 运行在浏览器模块工厂里，不能直接 import `lib/core.js`。`normalizePopoverHeight/Width`、校验与尺寸常量在 client 中有本地副本；改默认值、范围或校验规则时同步 `lib/core.js` 和 `client.js`。
- **UI 文案**：中文界面统一用「对话前缀」这个名称。按钮 title 是「对话前缀」，aria-label 是「选择对话前缀（已启用 x 条）」；搜索框、设置分组、预置项和显示模式等现有文案不要无故改回旧称。
- **文档边界**：Markdown 只描述本插件和 DSH 宿主接口，不要把其他插件的实现或体验当作设计依据，也不要写与其他插件的对比。README / CHANGELOG 需随功能变化同步更新。

## 常见修改入口

- 改预置校验、作用域、注入格式或标记解析：先改 `lib/core.js`，再检查 `lib/host.js` 与测试。
- 改持久化字段或新操作：同时改 `lib/core.js`（schema 校验/默认值）、`lib/host.js`（snapshot、`applyOperation`、旧数据兼容）、`client.js`（store 与 UI）、`tests/host.test.mjs` 与 `tests/ui.test.mjs` 的 `createRemote`/snapshot 断言。
- 改界面：编辑 `client.js` 的 CSS 模板字符串与组件，补 `tests/ui.test.mjs` 断言。一些测试会匹配 CSS 子串（例如 `.dcp-search`、`.dcp-resize-*`、`.dcp-prefix-body`），改样式后同步这些断言。
- 改弹窗尺寸：注意 `client.js` 中 store 默认值、`ui.open` 快照、`measurePopoverPosition`、内联 `style` 与设置页两个数字输入框之间的联动。
- 改 slot/DSH API 用法：先对照 README 的「已核对的 DSH 接口」；`tests/client.test.mjs` 会断言注册的 slot/UserText id 与注入字段。

## 测试与验证约定

- 使用 Node 内置 `node:test` 与 `node:assert/strict`，不新增测试框架。
- `tests/ui.test.mjs` 的组件测试运行在 `vm` sandbox 中；渲染前需要 `boot()` 提供的 fake `window`、fake require 和 `useDocumentPortal` props。新增 props/依赖时同步测试 harness。
- 修改设置页字段、弹窗或列表结构后，至少覆盖：渲染值、state snapshot、请求 payload、以及是否影响选中状态。
- 修改 Host 模块（`index.js`、`lib/*.js`）或 `package.json` 后，正在运行的本地 DSH Host 可能仍持有旧模块。当前本机 desktop profile 把 `node_modules/dsh-content-prefix` 链接到本仓库；需要重载插件（禁用再启用）或重启 DSH，再确认真实行为。Client 改动刷新窗口后生效。
- 临时文件放 `.tmp/`（已 gitignore），不要把缓存、日志或构建产物留在仓库。

## NPM 发布

见 [docs/npm-publish.md](./docs/npm-publish.md)。npm 发布成功后立即按文档更新 `index.json` 并推送 `master`，不等待 npm registry 可查；Discover 才能发现新版本。

## 代码风格

- 2 空格缩进、单引号、无分号；纯 JS，沿用现有 `h(...)` 组件写法和已有命名。
- 名称直接表达业务语义（如 `effectiveSelected`、`popoverHeight`、`setSelected`）；优先复用 `lib/core.js` 的纯函数和现有常量，避免重复新抽象。
- 用户文案、注释和文档用中文；技术标识（`content-prefix`、`content_prefix`、`dsh-content-prefix`、`dsh-content-prefix-v1`）不要改成中文。
- 不要修改已归档的 OpenSpec 变更来做新需求；新的行为变更另立变更，主规格参考 `openspec/specs/content-prefix/spec.md`。
