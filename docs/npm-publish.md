# NPM 发布

发布默认通过 GitHub Actions 自动完成，且只由 tag 推送触发：本机修改版本号并提交到 `master`，再推送匹配的 tag `v<version>`，远程工作流检查、测试并发布。npm 受理发布并进入 processing 即视为发布成功，不等待 registry 可查。普通 `master` 推送不会发布。

## 发布步骤

1. 确认当前分支为 `master`、没有与本次发布无关的未提交改动，且不落后于 `origin/master`。运行并确认通过：
   ```sh
   pnpm check
   pnpm test
   ```
2. 决定版本号：遵循 SemVer，用户未指定时默认升 patch；需要升 minor/major 时先向用户确认。用下面的命令确认目标版本尚未发布：
   ```sh
   npm view "dsh-content-prefix@<version>" version
   ```
3. 修改 `package.json` 的 `version` 和 `CHANGELOG.md`（标题改为 `## {version} - {YYYY-MM-DD}`），只提交这两个文件并推送 `master`：
   ```sh
   git add package.json CHANGELOG.md
   git commit -m "ci: 更新 version <version>"
   git push origin master
   ```
   仅推送 `master` 不会触发发布。
4. 在刚才的提交上创建并推送 tag。tag 必须是 `v<version>`，且与 `package.json` 的版本一致：
   ```sh
   git tag "v<version>"
   git push origin "v<version>"
   ```
   推送 tag 会触发 GitHub Actions 的 `Release` 工作流；tag 与 `package.json` 版本不一致时工作流失败，不发布。
5. 等待 `Release` 工作流完成。**发布成功标准**：`Release` 工作流成功，且 `Publish to npm` 步骤成功（npm 输出 `+ dsh-content-prefix@<version>`，或提示 `Your package is being processed` / 已进入 processing）。达到该标准即可回复发布成功，不需要等待 npm registry 可查，也不要等待 `stage` 或人工审批。
   - 本流程使用普通 `npm publish`，不进入 staged publishing；registry 传播可能需要几分钟，但不影响发布成功判定。
   - 工作流失败时报告失败步骤，不要擅自改为本地 `npm publish`。
6. 可选核验（不阻塞发布成功判定）：等 npm 可查后，再检查提交、版本和 provenance：
   ```sh
   git rev-parse HEAD
   git rev-parse "v<version>^{commit}"
   npm view "dsh-content-prefix@<version>" version gitHead dist.attestations --json
   ```
   `npm view` 暂时 404 不应判定为发布失败。

## 发布约束

- 只有推送 `v*` tag 才会触发发布；普通 `master` 推送不发布。
- `processing` 是 npm 受理发布后的处理阶段，此时即视为发布成功；不要等待 registry 完全可查，也不要等待 staged publishing 的人工审批。
- 默认不要执行本地 `npm publish`，不需要 npm 登录、OTP 或 `NPM_TOKEN`；本地应急发布仅在用户明确要求时使用。
- 发布工作流为 `.github/workflows/release.yml`；Trusted Publisher 绑定仓库 `tangjiahui-cn/dsh-content-prefix` 和该文件名，不要随意改名。
- 工作流必须包含 `permissions: id-token: write`，并使用 `npm publish --provenance`；不要配置 `registry-url`、`NODE_AUTH_TOKEN` 或 npm token secret。
- CI 使用的 npm 必须 `>= 11.5.1`（当前固定为 `npm@11.19.0`）。
- 修改 Trusted Publisher 时使用 `npm trust github ...` CLI，并发起 npm 账户 2FA 授权。
