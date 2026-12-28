# NPM 发布

发布默认通过 GitHub Actions 自动完成：本机修改版本号并推送 `master`，远程工作流检查、测试并发布，本机再从 npm registry 验证结果。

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
3. 修改 `package.json` 的 `version` 和 `CHANGELOG.md`（标题改为 `## {version} - {YYYY-MM-DD}`），只提交这两个文件：
   ```sh
   git add package.json CHANGELOG.md
   git commit -m "ci: 更新 version <version>"
   git push origin master
   ```
4. 等待 GitHub Actions 的 `Release` 工作流完成。**推送成功不等于发布成功**；工作流失败时报告失败步骤，不要擅自改为本地 `npm publish`。
5. 本机验证发布结果（工作流完成后执行；npm 暂时查不到时稍后重试）：
   ```sh
   git rev-parse HEAD
   npm view "dsh-content-prefix@<version>" version gitHead dist.attestations --json
   ```
   确认版本存在、`gitHead` 等于本次推送提交、且存在 provenance attestation 后，才能回复发布成功；否则回复“已推送，发布结果待确认”。

## 发布约束

- 默认不要执行本地 `npm publish`，不需要 npm 登录、OTP 或 `NPM_TOKEN`；本地应急发布仅在用户明确要求时使用。
- 发布工作流为 `.github/workflows/release.yml`；Trusted Publisher 绑定仓库 `tangjiahui-cn/dsh-content-prefix` 和该文件名，不要随意改名。
- 工作流必须包含 `permissions: id-token: write`，并使用 `npm publish --provenance`；不要配置 `registry-url`、`NODE_AUTH_TOKEN` 或 npm token secret。
- CI 使用的 npm 必须 `>= 11.5.1`（当前固定为 `npm@11.19.0`）。
- 修改 Trusted Publisher 时使用 `npm trust github ...` CLI，并发起 npm 账户 2FA 授权。
