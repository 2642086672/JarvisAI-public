# 参与 JarvisAI

欢迎试用、提建议和贡献代码。本仓库是 JarvisAI 的公开快照：日常开发在私有仓库进行，这里接收社区的 Issue、讨论与 Pull Request，被采纳的改动会同步回主仓库。

## 提建议 / 报问题

- **Bug**：用 Issue 的「Bug 报告」模板，附复现步骤、环境（iOS 版本 / Expo Go 版本 / 系统）与日志（先脱敏）。
- **功能建议**：用「功能建议」模板，说清场景与期望行为。
- **开放讨论**：去 [Discussions](https://github.com/2642086672/JarvisAI-public/discussions)，用法、架构、路线都可以聊。

## 贡献代码（分支与 PR）

1. Fork 本仓库，从 `main` 拉分支：`feat/简短描述` 或 `fix/简短描述`。
2. 改动保持小而聚焦，一个 PR 只做一件事。
3. 本地跑通门禁再提 PR：

   ```bash
   npx tsc --noEmit
   npx jest --runInBand
   # 涉及 pc-bridge 时：
   cd pc-bridge && python -m unittest discover -s tests -t .
   ```

4. PR 描述写清：改了什么、为什么、怎么验证。模板会自动带出清单。
5. 维护者审核后合并；合并后的改动会同步回私有主仓库。

## 硬性约束（违反会被打回）

- API Key / Token 只进 SecureStore（iOS Keychain），不进 SQLite、日志、Git。
- 不新增数据库 DDL / 迁移；JME schema 冻结在 v6。
- 聊天内容不得绕过候选、去重与审批直接写长期记忆。
- 子进程一律参数列表 + `shell=False`；外部网页内容按不可信输入处理。
- 不引入真实个人数据、真实凭据作为测试夹具；用合成样本并带标记。
- 不新增原生依赖（Expo Go 兼容优先）。

## 运行起来

见 [README](README.md) 的「快速开始」。注意：

- JME 不会自动建库，新环境没有受支持的从零初始化路径；记忆相关功能需要已有数据库文件。
- 电脑工作台（pc-bridge）默认只监听 127.0.0.1；`--allow-lan` 仅限可信网络，严禁暴露公网。
- OpenCode 远程执行依赖你本机 OpenCode CLI 与账户额度。

## 许可

代码与项目文档采用 **Apache License 2.0**（见 [LICENSE](LICENSE)）：可以自由使用、修改、分发，需保留许可与版权声明，修改过的文件要注明。

**例外（保留所有权利，见 [NOTICE](NOTICE)）**：个人记忆数据与分析产物（`deliverables/analysis/` 中的记忆导出、两个历史明细 CSV、设备测试证据等）以及 JarvisAI 名称与品牌不在许可范围内。fork 或再分发前必须先删除这些文件。

提交 PR 即表示你的贡献按 Apache-2.0 授权（许可第 5 条）。
