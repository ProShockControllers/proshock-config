# Portal 开发流程

- 在 `dev` 开发，提交前先同步远端。用 `git pull --rebase origin dev` 整理尚未推送的提交，保持历史线性。不要把 `main` 合回 `dev`，不要强推或删除共享分支。
- 提交前运行 `npm ci`、`npm test` 和 `npm run build -- --base /`。涉及设备协议时，在变更说明中记录与当前及上一发布版固件的兼容性验证结果和未验证项。
- 发布前从 `dev` 向 `main` 提交 PR，列出变更和测试结果。经维护者确认后用 **Create a merge commit** 合并。保留 `dev`，不直接向 `main` 推送。
- 合并到 `main` 会在测试和构建检查通过后自动发布 GitHub Pages 镜像。Vercel 主站单独发布，需另行确认。不要提交签名私钥、凭据或本机配置。
