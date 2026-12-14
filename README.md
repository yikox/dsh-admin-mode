# 管理员模式 · Administrator mode

DeepSeek Harness 第三方插件。一个安装包提供左侧「管理员模式」入口和 11 个会话／工作区管理工具。管理员模式是独立会话，不是权限预设：不会提升权限，也不会更改默认预设、沙箱模式或审批设置。

## 安装和打开

需要 **macOS 上的 DeepSeek Harness Desktop `0.3.0-rc.1` 或兼容的 `0.3.x` 版本**。在「插件 → 添加插件」输入 `dsh-admin-mode`，启用后展开左侧栏，在「新会话」上方点击「管理员模式」。如提示重启，用 **⌘Q** 完全退出并重新打开。首次创建使用列表里首个可用的已登记工作区；如果没有，先用侧栏的「添加工作区」登记一个。已有管理员会话会原地打开。

从旧本地版切换时，等正在运行的任务结束，在普通会话中停用旧的「管理员模式」和「会话管理工具」。如提示重启，先重启并确认旧两包都已停用，再安装并启用本包。不要同时启用：预设和工具名相同。历史不需要迁移。回退时也先停用本包并按提示重启，确认停用后再启用旧两包。

## 切换管理员工作区

打开「管理员模式」，点击输入框上方的 **管理员工作区 · 当前名称**，选择已登记的工作区，也可以用菜单里的「添加工作区」。按钮旁的路径是实际工作目录。空白会话上方另有一个普通工作区菜单，用它会离开管理员模式。

切换保留对话、历史和侧栏原分组，重新打开后沿用所选目录。后续文件操作、命令和未指定目标的 `session_create` 使用新目录；在 `workspace-write` 模式下，可写工作区也随之切换。已启动的进程继续使用原来的目录和权限。

只有当前配置的所有者能通过界面切换。请先等当前任务结束，并处理或移除排队消息。若尚未发送首条消息就移除了原工作区，请在侧栏重新添加原目录，再返回管理员模式。

## 在管理员会话中操作 Mac

在「插件」中启用官方 **Computer Use**，从左侧打开「管理员模式」，试着说「用 Computer Use 查看访达当前窗口」。首次访问应用时按提示授权；辅助功能和屏幕录制权限仍由 macOS 管理。

无需切换到 PTC，也不再要求两个插件的启用顺序。管理员会话和其他非 PTC 预设使用 DSH 提供的 `cua_run_code`，PTC 仍通过 `run_code` 调用 `cua`。停用官方 Computer Use 即可关闭这项能力。

## 现有工具

- 会话：`session_list`、`session_observe`、`session_create`、`session_rename`、`session_archive`、`session_send`、`session_migrate`、`session_model`。
- 工作区：`workspace_list`、`workspace_create`、`workspace_delete`。

会话工具不限定在管理员会话内，使用范围仍按 DSH 授权。发送是 Agent 转交，不是新的用户授权；复制只带已完成的聊天正文和附件引用；移除工作区不删除目录、文件或会话。归档不同于移除工作区：即使在只读模式下，DSH 也可能在沙箱外清理符合条件的干净 Git 工作树。

## 发版

首版由 npm 维护者批准。后续提高稳定版本号并推送 `main`，由 [GitHub Actions](.github/workflows/publish.yml) 发布；同版本不重发。首次自动发布前，在 npm [Trusted Publishing](https://docs.npmjs.com/trusted-publishers/) 中授权仓库 `yikox/dsh-admin-mode` 的 `publish.yml`，环境填 `npm-publish`，允许 `npm publish`。手动运行工作流只验证打包，不发布。

MIT 许可，见 [LICENSE](LICENSE)。管理员预设复用了 DeepSeek Harness Standard 的部分配置并保留其版权声明。
