# Tasks

## 1. DSH 接口与仓库约束核对

- [x] 1.1 用本机 DSH `0.3.0-rc.5` 的 live Slots 把 `conversation.input.left`、`conversation.input.overlay`、`settings.section`、`settings.section.icon` 的注册参数与 standardProps 写入 `README.md` 的开发与验证环境表；同时记录 `ctx.slots.entries('sidebar.settings') → row.store.create().actions.openSection(id)` 导航方式和不可用时的回退。验证：README 中的槽位名、版本号与实际安装一致。
- [x] 1.2 把已核对的 Host 事实写入设计依据：`agent/pre-step` 的 waterfall 入参、`decision` 字段、仅本轮 `payload.messages` 中 `source.kind === 'user'` 的过滤方式、重试不重复调用 pre-step、当前会话只按 `workspaceRegistry.list()` 的 `sessionIds` 唯一归属解析。验证：实现与测试引用 README 中记录的版本和字段，不用 `cwd` 猜项目。
- [x] 1.3 确认本仓库采用独立插件布局：`package.json`、`index.js`、`client.js`、`cordis.patch.yml`、`openspec/`、`assets/` 都在仓库根目录，仓库根即插件包根；不设 `plugins/*` 子包、pnpm workspace 或 monorepo 结构。验证：仓库根存在 `package.json` 且 `name` 为 `dsh-content-prefix`，不存在 `plugins/` 目录。
- [x] 1.4 固定仓库工具链：用 `volta pin node@24.21.0 && volta pin pnpm@11.26.0` 写入 `package.json` 的 `volta` 字段，并添加内容为 `24.21.0` 的 `.nvmrc`。验证：`volta which node` 解析到 `24.21.0`，`volta which pnpm` 解析到 `11.26.0`，`.nvmrc` 与 Node pin 一致；后续补齐 `package.json` 时保留现有 `volta` 字段。

## 2. 插件骨架与持久化

- [x] 2.1 补齐仓库根目录已有的 `package.json`（保留现有 `volta` 字段），新建 `index.js`、`client.js`、`cordis.patch.yml`、locale、icon；包名使用 `dsh-content-prefix`，row id 使用 `content-prefix`。验证：`node --check index.js` 与 `node --check client.js` 均通过。
- [x] 2.2 定义预置项类型（`id/label/value/scope/workspaceId/enabled/order/editorHeight`）、显示模式枚举和纯函数：label/value 类型与保留标记校验、空白行暂存、标题存在即可显示和选中、空 value 不产生空标记块、按唯一工作区解析作用域、有效选中过滤、排序合并、构造带 `<dsh-content-prefix-v1>` 标记的注入文本。验证：`node --test` 覆盖全局/项目过滤、仅标题可见、空内容不注入、缺失或多工作区归属、全局→项目排序和标记拒绝。
- [x] 2.3 用 Host `ctx.storageDomain` 声明并打开插件领域，持久化预置库（含 label/value/scope/workspaceId/enabled/order/editorHeight）、显示模式和按 sessionId 的选中集合；所有修改通过领域表串行读改写。验证：领域重开后数据保留、写入失败保留上次确认值、损坏/打开失败 fail closed、不退回临时文件或 localStorage。
- [x] 2.4 在 Host 用同一进程的、`auth: 'required'` 的 exact web-server 路由暴露操作：新增/删除预置、改单字段、移动项、启停、切换会话中的单个选中 ID、设置显示模式；Client 不提交整份文档覆盖。验证：并发操作不丢字段、无效输入和保留标记被拒绝、失败返回错误且不改 Host 快照。
- [x] 2.5 Client 从 Host 读取当前会话选择并在重载后恢复；不存在选择的会话按空集合处理，不注入、不扩成全项目默认选中；Client 缓存仅作展示，不作为权威来源。验证：重载同一会话后 checkbox 状态恢复，切换会话互不影响。

## 3. 使用页

- [x] 3.1 在 `conversation.input.left` 注册对话前缀入口（图标 + 有效选中数角标），点击用 `conversation.input.overlay` + document portal 打开浮层；标题为「对话前缀」，有明确项目时标题右侧为「全局 / 项目」分段按钮组，默认全局，无明确项目时隐藏「项目」，标题区不出现「已选 x 条」。验证：DOM/SSR 测试覆盖有/无项目两种状态、标题、按钮组默认和缺少旧文案。
- [x] 3.2 实现按作用域的 checkbox 列表与搜索；切换 tab 只换列表、不改变选中集合；搜索只过滤当前展示列表。验证：勾选两项后切 tab 仍保持，搜索后清空不丢选择，停用项不显示。
- [x] 3.3 实现左下角「选中x条」蓝色文字链接（无下划线），x 为有效选中总数，随预置启停、删除和项目上下文变化更新；x=0 时仍显示但禁用。验证：渲染测试断言数量变化、样式不含 underline、停用不计入。
- [x] 3.4 实现快照筛选：点击时复制有效 selected IDs 到 selectedViewIds 并跨作用域展示，之后取消勾选不删行；再次点击按最新有效集合刷新；切换作用域 tab 或关闭浮层退出；取消全部后链接禁用但仍可切 tab 或关闭退出。验证：覆盖点击、取消、刷新、切 tab、关闭、x=0 六种状态。
- [x] 3.5 实现「管理预置」入口：调用 `ctx.slots.entries('sidebar.settings')` 中条目的 `store.create().actions.openSection('content-prefix')`，封装为唯一 helper；失败时保留浮层并显示「请在『设置 — 对话前缀』中管理」。验证：单元测试断言目标 section id；真实点击打开该分区；模拟导航不可用不抛错并显示提示。

## 4. 配置页

- [x] 4.1 注册 `settings.section` 的「对话前缀」分区和 `settings.section.icon`，标题、说明文案使用确认版本（「管理全局与当前项目的对话前缀，勾选后，发送消息时会自动把选中的内容拼到消息开头。」）。验证：DOM/SSR 测试断言标题/说明文案与 sidebar 项存在。
- [x] 4.2 实现「全局 / 项目」分段控件（默认全局）和「当前项目：<工作区名>」显示；仅在唯一项目上下文存在时显示项目入口，缺失或多归属时隐藏，设置页从已挂载会话上下文或「管理预置」发起上下文获取，不按路径猜。验证：切 tab 时项目名称出现、列表只显示对应作用域；无上下文时项目入口不渲染。
- [x] 4.3 实现配置列表：外边框、名称 + 内容（label/value）、字数统计、拖拽手柄、启用/停用、上移/下移、删除；不显示「按钮预览」。删除按钮悬停显示红色，首次点击变为红色「确认」，第二次点击才删除，不使用浏览器确认弹窗。验证：渲染测试断言外框、字段、操作、字数存在且没有旧预览；停用后使用页不再显示或计数，重新启用恢复。
- [x] 4.4 实现新增/编辑/删除与作用域归属：点击新增立即在当前作用域末尾追加空白预置，连点几次就追加几条，不显示取消/创建按钮；新空行不报必填错误，字段变化即时保存，空行可在库中暂存但不算有效预置；全局—新增全局项，项目—绑定唯一当前工作区；含保留标记的 value 阻止保存并显示错误，已有值不变；删除清理所有会话选择，停用只临时失效且不清选择。验证：追加、即时保存、空白暂存、保留标记拒绝、停用恢复、二次点击删除和选择清理测试。
- [x] 4.5 采用紧凑管理页样式：820px 居中内容列、页头、列表标题与数量徽标；显示模式放在「显示风格」分组卡内的「显示模式」字段中；`＋ 新增对话前缀` 位于预置标题行右侧，点击后滚动并聚焦最新行；内容 textarea 可纵向拖拽调高并持久化成 `editorHeight`；排序（拖拽与上下移）结果持久化。验证：断言分组/按钮位置、新行聚焦滚动、textarea resize 后保存重开仍保留、重排后注入顺序变化。
- [x] 4.6 实现「显示风格」分组内的全局「显示模式」下拉框：「原文显示」「标签收起」两项，默认原文显示；通过 Host 持久化，切换立即保存并通知使用页/历史渲染。验证：首开默认原文显示、重启保留、下拉切换即时重渲染、无效值不覆盖已保存模式。
- [x] 4.7 验证停用、删除和项目上下文变化对有效选择的语义：停用不清选择、重新启用恢复；删除清除；无唯一项目时项目预置不显示、不计、不注入，上下文恢复后仍有效的已选项恢复。验证：选择集合、角标、注入结果同步变化。

## 5. Host 注入

- [x] 5.1 在 Host 的 `agent/pre-step` 上实现注入：只处理本轮 `payload.messages` 中 `source.kind === 'user'` 的消息，将有效选中项按「全局按 order → 项目按 order」拼到消息开头，整体包在一对 `<dsh-content-prefix-v1>…</dsh-content-prefix-v1>` 内，块间和结束标记后各用两个换行；标记内逐字使用 value、不加 label；无有效选择时调用 `next()` 结果原样返回。验证：单测断言目标消息文本、边界、顺序、空选择不修改、其他来源消息不变。
- [x] 5.2 处理多 step、重试和子会话：只按当前 payload 过滤改写，不扫描历史、不保存已注入 ID 列表；先 `next()`，仅 `decision.kind === 'enter'` 时返回 `{ ...decision, messages }` 保留 `startsRequestSeries` 等字段；工具往返和重试不重复，新用户消息才按当前选择注入。验证：单测覆盖工具往返 2 step、重试、新消息、子会话、runtime-context 不变。
- [x] 5.3 确保注入内容进入会话记录，模型看到的文本与记录一致（含标记）；不修改输入框草稿或发送前的 UI 状态。验证：集成测试断言提交消息文本含标记和前缀、未发送草稿不变；回放同一事件仍能读到完整原始文本。
- [x] 5.4 注入时按 Host 当前预置库与唯一工作区刷新有效集合，不依赖旧选中 ID 的完整性：删除、停用、无归属、多归属或项目变更不报错、不泄漏旧项目预置。验证：单测覆盖删除已选项、停用后不注入、重新启用后注入、项目切换和无项目上下文。

## 6. 历史消息与显示模式

- [x] 6.1 在 Client 向 `UiConversation.userText` 注册 matcher，声明自己的 UserText id，仅匹配从原文 offset 0 起、以同一个 `<dsh-content-prefix-v1>` 开始并以 `</dsh-content-prefix-v1>` 完整闭合的段；把覆盖该段的 node 接到 `conversation.user.text.node` renderer。验证：测试覆盖开头成对命中、中部同名、前导空白、未闭合均按原文，用户手打完整标记同样命中。
- [x] 6.2 实现「标签收起」renderer：默认低存在感灰色小字「已添加前缀」+ 小 chevron，无背景、边框、条数；点击文字展开前缀正文、再次点击收起，展开面板无「点击徽标收起」等额外文案；本地折叠状态不改原文。验证：渲染测试覆盖默认折叠、点击展开/收起、样式和缺少额外文案。
- [x] 6.3 实现「原文显示」renderer：隐藏开始、结束标记，以用户原文相同的普通文本样式直接显示完整前缀正文，再显示结束标记后的原有换行与用户原文；不出现「已添加前缀」或折叠控件。验证：渲染/文本测试覆盖多块正文、换行、没有标签和控件泄漏。
- [x] 6.4 将显示模式接入历史与消息渲染：刷新、切回、回溯和已有消息都按当前 Host 模式渲染；切换后立即重渲染；只改显示不改 `text`、字符偏移、Session 日志或复制原文；复制保留完整 `<dsh-content-prefix-v1>…</dsh-content-prefix-v1>`。验证：模式切换、刷新回看、原文不变、复制 raw、无前缀普通消息不受影响的测试。

## 7. 文档、发布与集成验证

- [x] 7.1 编写/更新插件 README（功能、安装、配置、使用、验证过的 DSH 版本、显示模式与复制原文的取舍）、locale、icon、CHANGELOG；包清单补齐 `files`/`exports`。验证：仓库根 `pnpm check`、`pnpm test` 通过，`npm pack --dry-run` 能列出运行文件。
- [x] 7.2 完成后运行 `openspec validate add-content-prefix-plugin --strict`。验证：validate 无错误/警告。
- [x] 7.3 由人工在真实 DSH 本地加载后验证：使用页/配置页、全局/项目 tab 与无项目时隐藏、多选、`选中x条` 快照与退出、管理入口成功打开及失败提示、一次发送注入、两种显示模式和复制原文。验证：人工记录实测步骤与结果；Agent 不代替人工视觉/端到端验收。（2026-12-25 用户确认）

## Workflow follow-up

- 评审通过后再按 `openspec-apply-change` 流程实施并归档本变更。
