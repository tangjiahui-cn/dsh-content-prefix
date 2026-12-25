# Design

## Context

- 本仓库是独立的 DSH 插件仓库（不是 monorepo），包名 `dsh-content-prefix`，代码位于仓库根目录。使用 Host + Client 的原生 JS 形态（Host `index.js`，Client 通过 `window.__ModuleLoader__.load` 注册），没有打包步骤。
- 工具链使用 Volta 固定在 `package.json` 的 `volta` 字段（Node `24.21.0`、pnpm `11.26.0`），`.nvmrc` 同样固定 Node `24.21.0`。
- 当前 DSH 版本为 `0.3.0-rc.5`。交互稿已确认（使用页、设置页、全局/项目作用域、`选中x条` 快照筛选、标题「对话前缀」）。
- 已确认的历史消息方案：真实消息用一对固定 `<dsh-content-prefix-v1>…</dsh-content-prefix-v1>` 标记包住前缀；显示模式默认「原文显示」，也提供「标签收起」。
- 确认的视觉稿截图已经迁移到 `assets/`：`usage-global.png`、`usage-project.png`、`usage-selected.png`、`config-global.png`、`config-project.png`、`prefix-message-collapsed.png`、`prefix-message-expanded.png`。它们仅作为实现参考，不进入插件包。
- 涉及 DSH API 时以本机安装文档和源码为准；README 记录验证过的 DSH 版本。

## Goals / Non-Goals

**Goals:**

- 在仓库根提供插件包 `dsh-content-prefix`，可独立安装和启用。
- 预置库持久化；全局与当前项目的作用域相互隔离。
- 使用页多选、`选中x条` 快照筛选、管理入口打开设置页。
- 在 Host 侧的发送前注入，保证模型看到的明文与入会话记录的明文一致，且不改输入框草稿。
- 选择状态按会话隔离并持续生效；测试可覆盖排序、注入、显示模式与状态变化。

**Non-Goals:**

- 不改成 monorepo，不新增 `plugins/*` 子包，也不引入 pnpm workspace。
- 不做自动按内容选择预置、冲突自动裁决、跨设备同步或云端同步。
- 不支持跨项目共享项目作用域预置；本项目外不展示、不注入。
- 不新增打包器或额外运行时依赖；继续走当前仓库的纯 JS 方案。

## Decisions

### 1. 新插件目录与包名

插件包位于仓库根目录（仓库根即插件包根），包名与仓库同名：`dsh-content-prefix`；插件 row id 使用 `content-prefix`。`package.json` 声明 `dsh.bundle.patch`、`dsh.client`、`exports`、`files`、`engines`、locale、icon，以及 `check` / `test` 脚本。本仓库不设 pnpm workspace，也不配置发布流水线。

### 2. UI 入口与设置导航

- 使用入口：`conversation.input.left` 增加对话前缀图标按钮，显示有效选中总数角标；点击后显示浮层。
- 浮层主体：`conversation.input.overlay` + `useDocumentPortal`，避免被输入框裁剪；标题为「对话前缀」，标题右侧是「全局 / 项目」分段按钮组。只有存在明确项目上下文时才显示「项目」。
- 设置入口：`settings.section` 注册「对话前缀」分区，`settings.section.icon` 提供图标。
- 「管理预置」从 `ctx.slots.entries('sidebar.settings')` 找到带 `store.create` 的条目，调用其 `handle.actions.openSection('content-prefix')`。不把它写成 `sidebar.settings` 的 owner prop，也不调用设置外壳的模块内部变量。
- 将上述调用封装为唯一 `openManager()` helper：每次调用都用 try/catch 保护，逐项检查所需方法。找不到入口或调用失败时返回 `false`，使用页保留浮层并显示「请在『设置 — 对话前缀』中管理」；不能抛错让入口失效。这个 slot store 用法不是当前 typed owner prop，升级 DSH 后要按实际接口与真实点击回归。
- 不把管理表单放进浮层；浮层只承担选择、搜索和选中筛选。设置页承担增删改、启停、排序、label/value 编辑和显示模式。

### 3. 数据模型与作用域

预置项字段：`id`、`label`（展示名称）、`value`（注入内容）、`scope`（`global` / `project`）、`workspaceId`（仅 project）、`enabled`、`order`、`editorHeight`。全局项不带 `workspaceId`；项目项绑定 DSH 的 `WorkspaceId`，不按标题或路径文本匹配。

- 当前项目 = 当前会话唯一归属的工作区。Host 用 `agent.id` 作为 `SessionId`，在 `ctx.workspaceRegistry.list()` 的结果中查找 `sessionIds` 包含该 ID 的工作区；恰好一个才返回该工作区。
- 会话未归属任何工作区、同时归属多个工作区，或 Host 没有 `workspaceRegistry` 服务时，当前项目为空。此时使用页与配置页都隐藏「项目」作用域入口，只保留全局预置；Host 不注入任何项目预置。不使用 `SessionHeader.cwd` 或显示标题作回退。
- 使用页是 session scope，直接用 `sessionId` 与 `useWorkspaces` 的 `items[].sessionIds` 按同一规则解析。设置页是 root scope：Client 用已挂载会话上下文登记当前会话，并在「管理预置」时把发起会话的上下文交给设置页；只有唯一、明确的会话上下文才显示「项目」，否则隐藏。
- 全局项在所有项目可见；项目项只在唯一匹配的工作区下可见、可勾选和注入。切换会话或工作区后重新解析，旧项目的有效选择立即失效，但原选择 ID 保留；重新获得同一工作区上下文时，仍存在且启用的选中项恢复生效。
- 作用域和项目在新增时根据当前 tab 决定；跨项目切换不迁移归属。
- 配置页与使用页默认选中「全局」；配置页「项目」tab 同时显示 `当前项目：<名称>`。
- 删除预置时在同一个 Host 操作中从所有会话选择集合移除该 ID。停用只让该项暂不生效，不清除选择：它不出现在使用页、不计入选中数、不注入；重新启用后恢复。
- 新建时允许立即写入一条空 `label`/`value` 的预置并放在当前作用域末尾；重复点击新增就重复追加。label 为空、仅空白字符的行可以保存，但必须从使用页、有效选中和注入中过滤掉；label 非空、value 为空的行在使用页显示并可选，但不贡献任何注入文本。`value` 保存时不做 trim；`value` 包含完整开始/结束标记时仍阻止保存并显示错误。
- 所有字段编辑在输入变化时立即发送单字段更新并持久化，不等待失焦，不提供创建、保存或取消按钮。Host 接受后才更新已确认的预置快照；保留标记校验失败时要显示错误且保留上一次有效值。

### 4. 持久化与会话选择

- 预置库、显示模式和按会话保存的选中集合都以 Host 为唯一权威，使用 DSH `ctx.storageDomain` 声明的插件领域持久化；不再使用 Client localStorage、自建 `$DSH_HOME` 文件或 `sessionPersistence`/Session 日志。
- 预置领域用稳定记录键保存预置项；会话选择表以 `sessionId` 为键；显示模式是全局单值偏好。具体领域名和 schema 在实现时按 `storageDomain` 的命名及版本规则定，但必须在同一领域/版本下声明。
- 所有修改都是 Host 方法：新增、删除预置，修改单字段，移动一项，启用/停用，切换会话中的单个 ID，设置显示模式。Client 不提交整库或整份选择文档来覆盖；Host 用领域表的串行 `update`/单次写入完成原子读改写。领域写入失败时保留最后已确认快照并向 Client 返回失败。
- Host 用 `webServer.register` 注册两个 exact 路由：GET `/plugins/dsh-content-prefix/state` 与 POST `/plugins/dsh-content-prefix/mutate`。两者显式 `auth: 'required'`，只读 JSON 并在请求体上限内解析，Client 用同源 fetch 携带现有会话凭据。选择与库写入都只经这些 Host 操作，路由本身不信任客户端传来的整库快照。
- Host 领域读取或打开失败时显示错误，禁用写入和注入，不把失败当成空库，不用 empty snapshot 覆盖已存数据。
- 预置的存在、启用状态、label 是否非空和当前项目有效性共同决定使用页的「有效选中集合」；每次读取或计数时从 Host 当前快照重新计算，不修补所有会话中的陈旧 ID。进入注入文本块时再过滤掉 value 为空或仅空白的项；如果过滤后为空，消息保持原样。预置库与选择集合是两份数据；Session 日志中不写选中标记。
- 全局和项目各有一条有序列表；合并注入时的顺序固定为 **global 按 order → project 按 order**。删除/停用/项目上下文变化后按当前数据重新计算。
- 选中状态随存储持久化。重载页面或重启客户端后，Client 从 Host 读取该会话的选择；Host 上不存在该会话的选择时按空集合处理，不会扩大成全项目默认选中。

### 5. 注入点与消息形状

Host 在 `agent/pre-step`（waterfall）上注册监听。只处理本次 `payload.messages` 中 `source.kind === 'user'` 的消息；不扫描历史消息，不根据上下文来源注入。若没有有效选中项，调用 `next()` 的结果原样返回。

- 先 `const decision = await next()`；只有 `decision.kind === 'enter'` 且包含本轮新的用户消息时才返回改写后的 `{ ...decision, messages }`。保留 `startsRequestSeries` 等其他字段。
- 已核对 DSH `agent-loop`：`decision.messages` 在首次 attempt 时逐条追加为 `user/message`，重试只重新准备请求、不再次调用 pre-step；工具下一步的 pre-step 只拿到该批新认领的消息。因此只按当前 payload 改写即可，不保存「已注入消息 ID」之类的跨调用去重状态，也不给已有消息重复加标记。
- 只处理 `source.kind === 'user'`，不改写 `runtime-context`、`agent.inject()` 上下文、工具结果或 assistant 消息。子会话有自己的 `SessionId`，没有选择集合就不注入。
- 合并固定格式（`{value}` 表示预置原文，块间两个换行）：

  ```text
  <dsh-content-prefix-v1>{global value 1}\n\n{global value 2}\n\n{project value 1}</dsh-content-prefix-v1>\n\n{用户原文}
  ```

  标记内不添加 label，不裁剪或转义已通过保存校验的 value；结束标记后固定两个换行再接原文。无有效选中项时消息完全原样。
- 只改这条 user message 的文本内容；不读取或依赖草稿 DOM，不改输入框。
- 注入发生在 DSH 的会话日志写入前，记录中的就是模型看到的完整文本，回放/审计一致。
- 保存校验只允许 value 不含上述开始/结束标记；不对模型输入再加额外引用、转义或说明。

### 6. 历史消息识别与显示模式

- 真实消息文本是持久化边界。Client 向 `UiConversation.userText` 注册 matcher（拿到完整 `text`、起始偏移、facts），通过类型扩展注册自己的 UserText id，并返回覆盖该标记段的 UserTextNode；renderer 注册到 `conversation.user.text.node` 的对应 key。DSH 的 user-text 只做显示替换，不改原始文本与偏移。
- 匹配 MUST 是语法匹配：从完整原文 offset 0 起，开头是 `<dsh-content-prefix-v1>`，并以对应的 `</dsh-content-prefix-v1>` 结束。只看这一段，不验证来源。消息中部的同形文本、开头带空白、没有完整闭合的标记都留给普通 `text`。用户自己发送或粘贴一个以完整标记对开头的消息也会被当作前缀；这是接受纯文本标记后的明确取舍。
- 保存时拒绝 value 含完整开始或结束标记，避免提前闭合或嵌套。接收到的合法前缀正文不再转义。
- 显示模式是设置页里的单个全局偏好 `displayMode`：`original`（原文显示）或 `collapsed`（标签收起），默认 `original`，与预置库一起由 Host 持久化。它不影响注入、Session 日志或复制文本。切换后当前和历史消息立即重渲染。
- **标签收起**：matcher 节点渲染为低存在感的灰色小字「已添加前缀」加一个小 chevron，不加背景或边框，不显示条数；本地状态默认折叠。点击切换为本消息的展开状态，显示 `11px / 17px`、`label-secondary` 的前缀正文，直接落在消息底色上，不使用独立背景或边框；再次点击收起。展开区域不显示「点击徽标收起」之类文案。组件状态只属于显示，不写回记录。
- **原文显示**：matcher 节点隐藏开始和结束标记，只按普通用户文本样式显示标记内的完整前缀正文；不显示「已添加前缀」，不提供点击折叠。结束标记后的两个换行继续接用户原文，形成与真实消息去掉标签后一致的展示。没有按钮、背景或额外标识。
- 两种模式都作用于刷新、切回和回溯时的用户消息文本；`conversation.chat.user.before` 只有 source/kind、拿不到文本，不能替代 user-text 渲染。
- 两种模式都只改显示；复制仍从原始消息文本得到包含 `<dsh-content-prefix-v1>…</dsh-content-prefix-v1>` 的内容。显示模式不改变 `userText` 的原文与字符偏移。
- 已加载的旧消息也按当前显示模式渲染；不把发送时模式固化在消息上。

### 7. `选中x条` 交互状态

Client 维护两个集合：`selectedIds`（实时选中）与 `selectedViewIds`（快照）。这里的「有效选中」会同时过滤不存在、停用、以及不属于当前唯一项目的项。

- 左下角链接显示有效选中总数 `x`，蓝色文字、无下划线；`x=0` 时仍显示但禁用。
- 点击链接（仅 `x>0`）时把当时的有效选中 ID 复制到 `selectedViewIds` 并进入筛选视图。筛选视图跨 global/project 展示快照中仍存在且启用的条目及其来源，仍显示 checkbox；之后勾选/取消只更新 `selectedIds`，不改快照、不删行、不即时重排。再次点击链接（若仍 `x>0`）按最新有效集合刷新快照。
- 切换作用域 tab 或关闭浮层都退出筛选；重新打开浮层默认全局且不是筛选视图。搜索只过滤当前可见列表，不改选择。
- 筛选视图内取消全部选择后，链接显示「选中0条」且不可点，快照行保留到切换 tab 或关闭。切换 tab 时先退出筛选，再显示新作用域的普通列表。
- 若预置被删除或停用，任何视图都不再显示它、不计入有效选中；这属于预置可用性变化，不要求在点击链接时立即清除其他未变化快照行。

### 8. 设置页与配置编辑

- 配置页在 `settings.section` 内，采用紧凑视觉：820px 居中内容列、带品牌色竖线的页头、小号标题/说明、圆角描边分组。标题「对话前缀」，说明使用确认文案；作用域分段控件默认「全局」，有明确项目时才显示「项目」并显示当前项目。没有项目时仍保留全局内容和新增按钮。
- 作用域行下方独立显示列表标题行：左侧显示「预置」和数量徽标，右侧是 `＋ 新增对话前缀`。预置列表有圆角外边框，每项为 label（名称）+ value（可多行 textarea，纵向可拖拽调高）+ 字数统计；行内提供拖动手柄、装饰性方形加号、启用/停用的眼睛按钮、上移、下移和删除，操作之间保留细分隔线。编辑器高度作为 `editorHeight` 存进该预置。
- 显示模式采用分组卡片样式：卡片头为眼睛图标 +「显示风格」，字段标题为「显示模式」，右侧是「原文显示 / 标签收起」下拉框（默认原文显示），下方带简短说明。
- 字段编辑在每次输入变化时立即提交并持久化，不需要失焦或保存按钮。新增空行不在创建时显示必填错误；空行和未完成内容允许保留，但不能进入有效选择。包含保留标记的 value 显示错误且不覆盖上一次有效值。删除不使用浏览器弹窗：第一次点击删除按钮只进入红色「确认」态，第二次点击才真正删除。
- 点击新增后，Host 返回 `createdId`；Client 把新行滚动到可见位置并聚焦该行名称输入框。连续点击多次时每次都按顺序追加，并最终定位到最新追加的行。
- 在配置页顶端增加「显示模式」下拉框设置，提供「原文显示」「标签收起」两项，默认原文显示；切换立即保存并驱动当前与历史消息重新渲染。
- 停用只改变有效性，不清除选择；删除清除所有会话的选择；编辑字段不改变已有选择。
- 新增按钮只追加空行，不再打开独立的「取消／创建」表单。

### 9. 测试与依赖边界

- 纯函数测试：label/value 校验、保留标记拒绝、作用域与唯一工作区解析、有效选中过滤、合并排序、注入文本构造、筛选状态转换。
- Client contract 测试：模块注册的 Slot/UserText id、matcher 的起始锚定与保留分隔符、Host state 读取与 mutation 调用、UI store 的 tab/关闭筛选重置、管理入口的打开方式与缺失回退、注入格式的客户端边界。
- React renderer 测试：重复点击新增直接追加相同数量的空行并聚焦最新行，输入变化无需失焦即发起更新，显示模式位于「显示风格 / 显示模式」分组，删除首次只进入确认态、再次点击才删除。
- 真实浏览器中的视觉与交互验证由人工执行，覆盖默认全局 tab、无明确项目时隐藏项目入口、checkbox、`选中x条`、管理入口跳转与失败提示、两种显示模式和复制原文。
- Host 测试：`agent/pre-step` 只改写本轮 `source.kind === 'user'` 消息、固定标记与两个换行、全局→项目顺序、无选择原样通过、工具往返/重试不重复、保留 decision 其他字段。
- 持久化测试：领域重开保留预置、选择、显示模式；损坏或打开失败 fail closed；并发更新串行且不丢字段；删除/停用/项目上下文变化只改变有效集合。
- 用 `node --check` 检查纯 JS，`node --test` 跑测试；不引入 bundler 或 React 额外依赖（Client 的 React 从宿主的 module table 取）。
- DSH 兼容性写进 README 的验证表；升级 DSH 后先核对 slot/metadata、settings slot store 的用法与 `agent/pre-step` 契约。

## Risks / Trade-offs

- **[设置导航依赖 slot store 形态]** 当前没有 typed owner prop 直接提供打开设置的函数，`row.store.create().actions.openSection(id)` 能工作但依赖设置外壳内部形态。→ 只在一处封装、每一步检查能力和 try/catch，失败显示设置路径提示；升级时做真实点击冒烟。
- **[DSH 接口版本]** 当前运行 `0.3.0-rc.5`，本插件尚无验证记录。→ 开工前按实际文档与 live Slots 核对具体 slot 与 pre-step payload；不足时修正接口，不复制旧版代码。
- **[注入重复]** 一次用户发送后模型可能有工具往返的多个 step。→ 只改写本次 pre-step 收到的 `source.kind === 'user'` 消息；DSH 重试不重新调用 pre-step，不额外记录已注入 ID。
- **[敏感信息]** 用户可能把账号、密码等敏感内容写进前缀；注入会进入会话记录、可能被同步/归档。→ 文档明确预置正文会进会话日志；设置页提示不要写入敏感信息，不鼓励把密码写成明文。
- **[标记进入模型与复制文本]** `<dsh-content-prefix-v1>` 会出现在模型输入、会话记录和复制结果中，可能增加 token；原文显示时复制也仍可看到标签。→ 标记保持固定最短形式，文档明确这是可识别边界的取舍。
- **[标记同形误判]** 用户自己输入或粘贴一个以完整标记对开头的消息也会被匹配，纯文本无法证明来源。→ 改用较长的固定标签降低碰巧出现概率；在规格和测试中明确接受这个限制，不宣称验证来源。
- **[标记边界破坏]** 前缀 value 中出现完整开始/结束标记会破坏边界。→ 保存时阻止含保留标记的 value；不靠运行时转义，因为那会破坏 value 原样注入。
- **[顺序不稳]** 全局与项目两套列表、拖拽和启停易导致顺序漂移。→ 统一 `order` 排序，固定 global→project 的顺序与分隔符，纯函数测试。
- **[筛选视图误导]** 快照筛选后取消勾选会保留旧行，x=0 时链接不可用。→ 链接文案始终显示实时有效数；切换 tab/关闭退出；测试覆盖取消全部后仍可退出。
- **[工作区识别]** 项目作用域不能用路径或名称猜。→ Host 用工作区账本的 `sessionIds` 做唯一匹配；无唯一归属时不显示项目 tab、不注入项目预置，测试覆盖所有分支。
- **[存储竞态]** 多个客户端/页面同时修改预置库或选择。→ Host 唯一权威、storageDomain 串行读改写、单字段/单 ID 操作，不接受整文档覆盖；写失败保留上次确认值并返回错误。
- **[显示模式与复制不一致]** 原文显示时界面没有标签，但复制会带标签。→ 这是只改显示的既定取舍，在 README 和测试中明确，不修改记录来让界面更好看。

## Migration Plan

- 新增插件不需要数据迁移；老用户安装后在设置页从空库开始。
- 安装前先在仓库根运行 `pnpm check` / `test`，再用 DSH 插件管理器安装本仓库目录。
- 回滚：禁用/卸载插件即可停止 UI 注入；已写入会话记录的已发送前缀无法撤回，不能把它当作可清除的操作。

## Resolved API Facts

- 本机 `Runtime.getVersion` 返回 `0.3.0-rc.5`。
- live Slots 中 `conversation.input.left`、`conversation.input.overlay`、`settings.section`、`settings.section.icon`、`conversation.user.text.node` 均存在；`settings.section` 是 root scope，只有 `close` owner prop，没有 sessionId。
- `agent/pre-step` 是 waterfall，入参为 `{ agent, messages, turn, step, signal, modelSelection }`，`decision` 的 `enter` 字段为 `messages` 与可选的 `startsRequestSeries`。DSH `agent-loop` 在首次 attempt 追加这些 `user/message`，重试不再调用 pre-step。
- DSH Workspace 的会话归属保存在每个工作区的 `sessionIds` 账本中，不是 SessionHeader 上的 `workspaceId`。正常 UI 用 `Workspace.items[].sessionIds` 计算会话所在工作区；无归属时会话可处于 Ungrouped。
- 「管理预置」的打开方式：在 `ctx.slots.entries('sidebar.settings')` 中逐项检查 `row.store.create().actions.openSection(sectionId)`，可打开设置分区；失败时保留浮层并显示设置路径提示。
- DSH `ctx.storageDomain` 提供持久化领域、表记录和串行 `update`，可用于插件自有数据，不存放于 Session 日志。
- DSH 的 route handler 默认要求认证；本插件的 state/mutate 路由显式保持 `auth: 'required'`，并以 same-origin fetch 调用。
