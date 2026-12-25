# NPM 发布

`dsh-content-prefix` 的 npm 发布步骤。发布前确认工作区干净，并运行 `pnpm check`、`pnpm test`。

## 发布步骤

1. 更新 `package.json` 的 `version`，默认升 patch，遵循 SemVer。例如 `0.1.0` → `0.1.1`。
   - 首次发布时确认 `package.json` 没有 `"private": true`。
2. 提交代码，提交信息为 `ci: 更新 version {version}`，将 `{version}` 替换为实际版本号。
3. 执行 `npm publish`。
4. `npm publish` 提示成功后即视为发布成功，直接提示用户；不要再用 `npm view`、registry 或其他方式额外验证。首次发布时 npm 可能提示 `Your package is being processed`，同样以命令的成功提示为准。

发布成功的输出包含：

```text
npm notice Your package is being processed and may take a few minutes to become available.
+ dsh-content-prefix@<version>
```

## 登录与浏览器验证

先检查当前 npm 登录状态：

```sh
npm whoami
```

### 需要登录

如果返回 401 或提示未登录，使用浏览器登录：

```sh
npm login --auth-type=web --registry=https://registry.npmjs.org/
```

- 由 Agent 在**后台任务**中启动登录，读取输出里的登录地址并发给用户，请用户打开浏览器完成登录。
- 保持后台任务运行，等待输出 `Logged in on https://registry.npmjs.org/.`；不要同时重复启动登录任务。
- 登录成功的 token 保存在 npm 配置中，不要在对话、日志或文档里打印 token。

### 发布需要二次验证（EOTP）

即使已经登录，`npm publish` 仍可能因为账号开启了 2FA 而要求额外验证：

```text
npm error code EOTP
npm error This operation requires a one-time password.
npm error Open this URL in your browser to authenticate:
```

Agent 的普通命令环境可能没有 TTY，npm 会把验证地址显示成 `***` 并直接退出。此时应在伪终端中重新执行发布，让 npm 显示完整地址并持续等待：

```sh
mkdir -p .tmp
script -q .tmp/npm-publish.log npm publish --browser=false
```

- 把后台任务输出中的 `https://www.npmjs.com/auth/cli/...` 地址发给用户，请用户打开浏览器授权。
- **不要取消后台任务**，授权完成后它会在原进程里自动继续发布。
- 用户回复已完成授权后，收集后台任务输出，确认出现 `+ dsh-content-prefix@<version>` 的成功提示即完成。
- 如果用户中断或任务超时，再重新执行命令获取新的验证链接；旧链接不要复用。

也可以由用户在终端自行运行 `npm publish` 并完成浏览器授权，然后告知 Agent 发布成功。

## 本次发布记录

- 版本：`0.1.0` → `0.1.1`
- 提交：`417a798 ci: 更新 version 0.1.1`
- 过程：首次发布前移除 `package.json` 的 `"private": true`；`npm login --auth-type=web` 登录成功；`npm publish` 遇到 EOTP，通过浏览器授权后输出 `+ dsh-content-prefix@0.1.1`，按上述成功标准视为发布成功。
