# 管理员模式 · Administrator mode

DeepSeek Harness 第三方插件。一个安装包提供左侧「管理员模式」入口和 11 个会话／工作区管理工具。管理员模式是独立会话，不是权限预设：不会提升权限，也不会更改默认预设、沙箱或审批设置。

## 安装和打开

需要 **macOS 上的 DeepSeek Harness Desktop `0.2.2-rc.5`**。在「插件 → 添加插件」输入 `dsh-admin-mode`，启用后从左侧打开「管理员模式」。如提示重启，用 **⌘Q** 完全退出并重新打开。首次创建使用列表里首个可用的已登记工作区；如果没有，先用侧栏的「添加工作区」登记一个。已有管理员会话会原地打开。

从旧本地版切换时，等正在运行的任务结束，在普通会话中停用旧的「管理员模式」和「会话管理工具」。如提示重启，先重启并确认旧两包都已停用，再安装并启用本包。不要同时启用：预设和工具名相同。历史不需要迁移。回退时也先停用本包并按提示重启，确认停用后再启用旧两包。

## 现有工具

- 会话：`session_list`、`session_observe`、`session_create`、`session_rename`、`session_archive`、`session_send`、`session_migrate`、`session_model`。
- 工作区：`workspace_list`、`workspace_create`、`workspace_delete`。

会话工具不限定在管理员会话内，使用范围仍按 DSH 授权。发送是 Agent 转交，不是新的用户授权；复制只带已完成的聊天正文和附件引用；移除工作区不删除目录、文件或会话。

## 发版

首版由 npm 维护者批准。后续提高稳定版本号并推送 `main`，由 [GitHub Actions](.github/workflows/publish.yml) 发布；同版本不重发。首次自动发布前，在 npm [Trusted Publishing](https://docs.npmjs.com/trusted-publishers/) 中授权仓库 `yikox/dsh-admin-mode` 的 `publish.yml`，环境填 `npm-publish`，允许 `npm publish`。手动运行工作流只验证打包，不发布。

MIT 许可，见 [LICENSE](LICENSE)。管理员预设复用了 DeepSeek Harness Standard 的部分配置并保留其版权声明。
