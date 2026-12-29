<div align="center">
  <img src="https://raw.githubusercontent.com/tangjiahui-cn/assets/master/dsh-content-prefix/icon-v1.svg" alt="" width="64" height="64">
  <h1>对话前缀</h1>
  <p><code>dsh-content-prefix</code> · DeepSeek Harness（DSH）插件</p>
</div>

把常用说明保存为可复用的「对话前缀」预置，按全局和当前项目管理。在会话中勾选后，之后发送的每条用户消息会自动在开头带上选中的内容；仍保留原始消息、模型输入和复制文本中的前缀标记。

## 功能

- **全局 / 项目预置**：项目预置绑定 DSH 的 `WorkspaceId`。只有会话唯一归属一个工作区时才显示项目入口；否则只显示全局预置。
- **会话级选择**：选择与会话绑定，连续发送持续生效；切换会话互不影响，刷新后仍会恢复。
- **新对话默认勾选**：每个预置左侧的 checkbox 表示新对话默认选中，悬停立即显示带向下小三角的 DSH 风格深色提示「新对话默认选中」。全局预置对任一新会话生效，项目预置只对其所属项目的新会话生效；已有消息的会话不受影响，新会话内仍可取消勾选。
- **选择浮层**：在输入框工具行点击对话气泡图标打开。支持搜索、按作用域多选、行内编辑和尺寸拖拽。
- **设置页**：在「设置 → 对话前缀」中新增、编辑、启用/停用、排序和删除预置；还可以调整弹窗宽高与历史消息的显示模式。
- **历史消息显示**：提供「原文显示」和「标签收起」两种展示方式，只影响 Client 渲染。
- **Host 注入**：在 `agent/pre-step` 中把当前会话的有效预置注入用户消息，注入后的消息进入会话记录和模型输入。

## 截图

### UI 选择页

<img src="https://raw.githubusercontent.com/tangjiahui-cn/assets/master/dsh-content-prefix/dialog-v1.png" alt="UI 选择页：对话前缀选择浮层" height="300" style="max-height: 300px; width: auto;">

### 设置页

<img src="https://raw.githubusercontent.com/tangjiahui-cn/assets/master/dsh-content-prefix/settings-v1.png" alt="设置页：对话前缀设置" height="300" style="max-height: 300px; width: auto;">

## 使用

### 选择浮层

- 图标右上角的角标表示当前会话已启用的前缀数量；超过 999 时显示「999+」，悬停显示「对话前缀」。
- 浮层以图标为锚点向上弹出，使用保存的固定宽高。拖拽顶部调整高度，拖拽右侧调整宽度，拖拽右上角同时调整宽高，松开后持久化。
- 左下角「选中x条」前提供三态全选框：全部可用预置已选时为勾选，部分选中时为半选，未选中时为未选；点击可全选当前会话的全部可用预置或取消这些预置，停用或其他项目预置的原始选择不受影响。
- 点击左下角「选中x条」会按当时有效选择做一次快照筛选，按钮文字随后变为「切换全部」；点击「切换全部」退出筛选。切换作用域或关闭浮层也会退出筛选。
- 鼠标移到预置行上时显示「编辑」。点击后该行 value 变为文本框，右上角出现「取消 / 保存」；编辑不会切换选中状态。点击选择浮层右下角的齿轮图标可以打开设置页管理预置。

### 设置页

- 插件管理器的「对话前缀」详情页中，「设置」标签会复用同一设置页；数据仍由 Host 的 `storageDomain` 统一保存。
- 顶部显示带竖线的标题「对话前缀」和说明文案，其下为「对话前缀 / 显示与交互」两段式标签栏，默认显示「对话前缀」的预置管理；「显示风格」「使用风格」「角标风格」统一放在「显示与交互」中。
- 「显示风格 → 显示模式」提供「原文显示」和「标签收起」（默认）下拉选项。
- 「使用风格」中的「弹窗高度设置」（200–800px，默认 500px）和「弹窗宽度设置」（260–800px，默认 338px）仅在下次打开选择浮层时生效。
- 「角标风格 → 角标样式」提供「实心白字」（默认）、「空心黑字」和「无」三个下拉选项，控制输入框工具行对话前缀入口的数量徽标样式；其中「空心黑字」为白底无边框、柔和阴影、最小宽度 20px。
- 底部显示「改动会自动保存并立即生效，无需重启。」以及仓库 Star 支持链接。
- 预置项左侧的 checkbox 控制「新对话默认勾选」，点击即持久化；它只决定尚未开始的新会话的初始选择，不改变正在继续的会话。空白新会话在首次发送用户消息时把当时有效的默认勾选固定为会话选择，之后切换默认标记不会追改该会话；在会话浮层中手动勾选或取消后，以该会话的显式选择为准。
- 点击「＋ 新增对话前缀」会立即在末尾追加一条空白预置，并滚动、聚焦到该行。字段输入即保存，没有取消/创建按钮。
- 删除按钮首次点击进入红色「确认」态，第二次点击才真正删除。拖拽左侧手柄或使用上下移动按钮可以排序。

## 消息格式

只有当前会话的有效选中项非空时才注入：

```text
<dsh-content-prefix-v1>{全局 value 1}\n\n{全局 value 2}\n\n{项目 value 1}</dsh-content-prefix-v1>\n\n{用户原文}
```

- 全局预置在前，项目预置在后；同作用域按配置中的顺序排列。
- 标记内不添加 label，不对通过校验的 value 做裁剪或转义；包含完整保留标记的 value 不允许保存。
- 无有效选中项时不添加标记，原文保持原样。
- 工具往返和重试由 DSH 的 pre-step 生命周期保证不会重复注入。

## 显示模式

默认是「标签收起」，可在「设置 → 对话前缀 → 显示与交互 → 显示风格 → 显示模式」中切换为「原文显示」。

- **原文显示**：隐藏首尾标记，以普通用户文本样式直接显示前缀正文。
- **标签收起**：默认折叠为低存在感的「已添加前缀」；点击展开前缀正文，再次点击收起。展开的正文使用更小、更淡、无独立背景的文本样式。

切换立即作用于当前会话和历史消息。只匹配从消息开头 offset 0 开始的完整标记对；中部的同形文本、前导空白或未闭合标记按原文展示。

> [!NOTE]
> 显示模式只改变 Client 的呈现。**会话记录、模型输入和复制文本始终保留完整标记**；原文显示时复制原始消息仍会得到带标签的文本。

### 已知限制与取舍

- 固定标记是纯文本，不能证明来源。用户自己输入一条以完整 `<dsh-content-prefix-v1>…</dsh-content-prefix-v1>` 开头的消息，也会按带前缀消息展示。
- 没有唯一项目上下文时不显示项目作用域，也不注入项目预置；不使用 `cwd` 或工作区标题作猜测。
- 停用只会让预置暂时不生效，不删除原选择；重新启用后恢复。删除会从所有会话的选择集合中清理该预置。

## 安装

支持 DSH 桌面端或 Web 端，安装后不需要构建步骤。

### 从插件市场安装

在 DSH 中打开 **Plugins → Discover → Index sources**，添加：

```text
https://raw.githubusercontent.com/tangjiahui-cn/dsh-content-prefix/master/index.json
```

然后在 Discover 中搜索「对话前缀」并安装。

### 从 npm 安装

```sh
dsh plugin --profile <你的 profile> add dsh-content-prefix
```

### 从本地目录安装

在 DSH 的插件页使用「添加插件」，选择本仓库目录安装。

启用后：

1. 打开「设置 → 对话前缀」，新增全局或项目预置。
2. 在会话输入框工具行点击「对话前缀」图标，勾选要用于该会话的预置。
3. 正常发送消息，Host 会在消息进入模型前注入前缀。
4. 在设置页切换「原文显示 / 标签收起」查看历史消息。

## 开发

| 项目 | 值 |
| --- | --- |
| DSH | `0.3.0-rc.5`、`0.4.0-rc.1` |
| Node.js | `24.21.0`（Volta pin + `.nvmrc`） |
| pnpm | `11.26.0`（Volta pin） |
| 包 / 插件 row | `dsh-content-prefix` / `content-prefix` |
| 自动测试 | `pnpm test`（Node 内置测试，共 62 项） |
| 真实浏览器视觉/端到端 | 人工验证 |

在仓库根运行：

```sh
pnpm check
pnpm test
openspec validate --all --strict
```

`pnpm check` 只做语法检查；没有构建、dev server 或 watch 命令。更多开发约定见 [AGENTS.md](./AGENTS.md)。

### 已核对的 DSH 接口

- `conversation.input.left`、`conversation.input.overlay`、`settings.section`、`settings.section.icon`、`conversation.user.text.node` 在 `0.3.0-rc.5` 与 `0.4.0-rc.1` 均存在。
- `agent/pre-step` 是 waterfall；返回 `enter` 的 `decision.messages` 会在首次 attempt 写入 `user/message`，重试不会重新调用 pre-step。处理时先调用 `next()`，只替换本轮已认领且 `source.kind === 'user'` 的消息，并保留 `startsRequestSeries` 等 decision 字段。
- DSH 工作区会话归属来自 `Workspace.sessionIds`，不是 `SessionHeader` 的字段；使用 `agent.id` 与 `workspaceRegistry.list()` 返回的 `Workspace.id` 做唯一匹配，同时兼容旧 `workspaceId` 字段。`settings.section` 是 root scope，只收到 `close`。
- 「管理预置」通过 `ctx.slots.entries('sidebar.settings')` → `row.store.create().actions.openSection('content-prefix')` 打开设置分区；不可用时保留浮层并提示设置路径。
- 预置、会话选择和显示偏好使用 `ctx.storageDomain` 的 `content_prefix` 领域（版本 1）；Client 通过同源、默认要求认证的 `/plugins/dsh-content-prefix/*` 路由读写，不把 localStorage 当作权威数据源。

### 包结构

```text
index.js                 Host 入口：storageDomain、pre-step、鉴权路由
client.js                Client 入口：选择浮层、设置页、历史消息显示
lib/core.js              纯规则：校验、作用域、注入文本、标记解析
lib/host.js              Host 数据模型、storage schema、pre-step waterfall
lib/api.js               同源 JSON 状态与操作路由
cordis.patch.yml         content-prefix 插件行
locale/                  zh / en 元数据
tests/                   core、Host、Client contract、UI 测试
openspec/                主规格与已归档变更
AGENTS.md                给编码 agent 的仓库约定
```

### 数据与故障行为

- 预置库（含每个预置的默认勾选标记）、显示偏好和按 `sessionId` 保存的选中集合由 Host 的 `content_prefix` storage domain 持久化。
- 新对话默认勾选只跟踪普通（非子 Agent、非 seeded）的空白会话；首次发送用户消息或用户在浮层中手动选择后，该会话转为显式选择并停止跟随默认标记。
- 所有写操作在 Host 串行排队；删除会清理所有会话中的该预置 ID。Client 不提交整份库覆盖其他修改。
- 领域打开或读取失败时 fail closed：不把失败当作空库覆盖，不修改消息；读取仅发生错误时消息原样通过。
