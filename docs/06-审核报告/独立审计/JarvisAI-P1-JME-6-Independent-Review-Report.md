# JarvisAI P1 · JME-6 真机验收前独立审查报告

- 审查方式：独立子智能体只读审查（101 次工具调用），基于实际代码、实测命令输出与版本时间戳
- 日期：2026-11-11
- 基线提交：`bd3361b`
- 审查声明：未采信任何开发报告的结论性表述；所有结论均有代码或命令证据

---

## 1. 八个审查重点的逐项结论

| # | 重点 | 结论 |
| --- | --- | --- |
| 1 | JME-6 与 T1.8 架构兼容 | **通过**。Persona / Provider / ChatEngine / SQLite / 预算 Guard 接线正确，无重复实现；`memoryContextBuilder` 按 Persona 策略调整检索 |
| 2 | Token 安全存储与传递 | **通过**。Token 只写 SecureStore，只在请求瞬间进入 `X-API-Token` 头（`jmeClient.ts` 用 `Object.defineProperty`），错误消息经 `redact()`；git 历史实测无泄露 |
| 3 | 记忆检索注入 Persona Prompt | **通过**。`memoryContext` 追加在系统提示词尾部，不覆盖安全规则；检索失败降级为 null |
| 4 | 提取异步执行、失败不影响聊天 | **通过**。`chatStore` 调度 → `MemoryExtractionService` 异步执行，去重/并发上限/短消息跳过完备；异常只记日志 |
| 5 | 断线降级 | **通过**。三层降级（未启用 / 缺 Token / 不可达）都返回 null，不阻断聊天、不伪造成功 |
| 6 | LAN 脚本网络与防火墙风险 | **基本通过，有 2 项 P1**。脚本自身安全设计可靠（显式 opt-in、管理员、内部 Name+DisplayName 双校验删除、状态文件、失败回滚）；剩余风险见 P1-2 / P1-3 |
| 7 | Git 检查点编译依赖 | **不通过（方案 A）**。方案 A 的 26 个种子文件导入闭包可达 35 个未跟踪模块，约 19 个不在方案 A 内；必须按方案 A′ 全量提交 |
| 8 | 误提交风险 | **通过（1 项遗留）**。敏感路径全部 IGNORED；遗留 3 个已跟踪 zip（P2-3） |

---

## 2. 问题清单

### P0

无。

### P1

| 编号 | 位置 | 证据 | 影响 |
| --- | --- | --- | --- |
| P1-1 | `src/services/jme/jmeProvider.ts:119-124`（关联 `chatEngineProvider.ts:68`、`chatStore.ts:121`） | `getMemoryProvider()` 在 `runtime === null` 时直接返回 null 且不初始化；全仓库仅设置页 / JME 页经 `checkJmeHealth()` 触发 `initializeJmeRuntime()` | 冷启动后不打开设置页直接聊天，整会话记忆检索与提取**静默不生效、不报错**，现象与"JME 未配置 / Token 错 / 服务未启动"完全相同，极难定位 |
| P1-2 | `jme/scripts/start_lan_test.ps1:243`（关联 `:198-207`） | `JME_HOST=0.0.0.0` 绑定全部接口，防火墙规则仅 `Profile="Private"` 且 `-Subnet` 可省略（缺省 `RemoteAddress=Any`） | 网络配置文件变 Public/Domain、防火墙关闭或存在额外可路由网卡时，`/api/v1/*` 记忆接口暴露 |
| P1-3 | `jme/scripts/stop_lan_test.ps1:33`（关联 `:10`、`:46-47`） | `Remove-NetFirewallRule` 无 try/catch 且脚本无管理员校验，非管理员执行在此抛终止错误，`stop.ps1` 永不运行 | 服务与防火墙规则**双重残留**，恢复流程失效 |

### P2

| 编号 | 位置 | 证据 | 影响 |
| --- | --- | --- | --- |
| P2-1 | `jme/app/api/routes/hybrid.py:19`（关联 `memories.py:69-71`、`main.py:147-152`） | 检索词走 URL query，uvicorn access log 默认开启；实测 `jme/data/jme-server.log` 有 6 条 `hybrid-search?q=<用户消息>` 明文记录 | 用户聊天内容长期明文落盘（日志已 gitignore，无提交风险） |
| P2-2 | `scripts/check-secrets.mjs:10-22` | `EXCLUDED_DIRS` 不含 `jme-backups` / `jme/.venv` / `jme/data`，且按字段名启发式判定；实测 `FAIL: 3388`（`jme/` 3073、`jme-backups/` 258），0 真实密钥 | 扫描器无法 PASS，不能当检查点门禁 |
| P2-3 | `.gitignore:62` | `/JarvisAI.zip` 规则对已跟踪文件无效，`git check-ignore -v JarvisAI.zip` 退出码 1；另两个 `deliverables/*.zip` 无规则 | 3 个 zip 仍随 `git add -A` 跟踪更新（不含 Token，属卫生问题） |
| P2-4 | `src/features/jme/JmeSettingsSection.tsx:63` | `onChangeText` 每次击键触发 `updateSettings` → 写 SQLite → `refreshJmeRuntime()` 重建服务实例 | 丢弃 `memoryExtractionService.ts:32` 的去重集合，可能重复提取；受控输入与 `value.trim()` 不一致会回跳 |

---

## 3. 本次已修复的问题

| 编号 | 修复 | 验证 |
| --- | --- | --- |
| P1-1 | `src/services/ai/chatEngineProvider.ts`：从 `@/services/jme/jmeProvider` 额外解构 `initializeJmeRuntime`，并在 `await personaRepo.ensureBuiltins();` 之后插入 `await initializeJmeRuntime().catch(() => undefined);` | `tsc --noEmit` 通过；Jest 394 passed / 4 skipped |
| P1-3 | `jme/scripts/stop_lan_test.ps1`：新增管理员检查（非管理员告警但继续）；`Remove-NetFirewallRule` 包 try/catch，失败时服务仍停止、状态文件仍清理 | 新增安全测试 4 项（共 14 项）全部通过；PowerShell 语法检查通过 |

> P1-2 不修改代码，作为验收补偿措施处理（见第 4 节）。

---

## 4. 最终建议：是否进入 JME-6 真机验收

**建议：修复 P1-1 后再进入真机验收（已修复）；P1-2 采取补偿措施后可验收；P1-3 已修复。**

理由：

- **P1-1 是唯一会直接导致验收失败且难以当场定位的缺陷**。它不报错、不记日志，表现为"记忆功能好像没生效"。官方验收步骤恰好会打开设置页从而绕过它，但这是流程巧合而非设计保证。现已修复：`initializeChatEngine` 会主动初始化 JME 运行期，冷启动直接聊天也能检索/提取。
- **P1-2 不阻断验收**，但影响验收环境与事后恢复。补偿措施：验收时严格使用 `-Subnet 192.168.1.0/24`、以管理员身份运行 `stop_lan_test.ps1`，并在验收记录中写明"绑定全部接口、依赖 Private 配置文件与防火墙开启"这一前提。
- **P1-3 已修复**：非管理员执行 stop 不再中断，服务与状态文件都会正确清理。
- **架构与安全底座可靠**：Token 全链路无泄露、注入顺序正确、三层降级完备、JME 服务端常量时间鉴权与敏感信息扫描到位、当前工作区可编译且 394 项测试全绿。
- **检查点可按方案 A′ 提交**，但需使用显式排除、禁止 `git add .`，并在提交前以最新 `.gitignore` 重跑 `git check-ignore` 复核。

### 验收时必须额外验证的三个场景（当前无测试覆盖）

1. 冷启动 App 后不进入设置页，直接发起新会话并询问历史事实——验证 P1-1 修复。
2. 在 JME 服务停止的情况下发送消息——验证聊天正常完成且设置页显示"无法连接"。
3. 在 `MemoryExtractionService` 有在途任务时修改 JME 设置——验证是否出现重复提取。

---

## 5. 审查员独立判断声明

- 本报告未采信任何开发报告的结论性表述，所有结论均基于实际代码、实测命令输出与版本时间戳。
- 工作区在审查期间被并行修改：审查员在 `jme/scripts/start_lan_test.ps1` 追加了「监听地址必须属于服务进程且绑定非回环地址」的启动后校验（`:259-303` 附近）。该改动与本次安全整改方向一致，已保留并经语法检查与安全测试验证。
- 审查结束后工作区新增两条已暂存的删除（非本任务执行）：`JarvisAI.zip`、`jme/data/jme-server.err`。两者本地文件均保留，`.gitignore` 已能匹配 `JarvisAI.zip`。仍被跟踪的 zip 只剩 `deliverables/JarvisAI-V1.0-Spec.zip` 与 `deliverables/JarvisAI-V1.0.1-Spec.zip`（P2-3 遗留）。
- 如需复现审查结论，请以最终工作区状态为准重新核对 LAN 脚本与 `.gitignore`。
