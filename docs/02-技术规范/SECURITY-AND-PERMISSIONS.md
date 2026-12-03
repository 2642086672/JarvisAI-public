# 安全与权限

> 基线：2026-11-17，HEAD `71311ed`。
> 本文只描述**已核实**的安全机制与明确缺口；不把设计、测试或“字段齐备”写成安全验收通过。
> 相关：[`MEMORY-SYSTEM.md`](../03-功能模块/Memory/MEMORY-SYSTEM.md)、`docs/JarvisAI-2.0-Authority-Spec.md`、`deliverables/reports/JW-03-REPORT.md`

---

## 1. 安全结论速览

| 问题 | 当前答案 |
|---|---|
| 有账号体系吗 | **没有** |
| 有人员级身份认证吗 | **没有**；只有共享 API Token |
| 审批能证明是谁点的吗 | **不能**；审计 `authorization_verification_result=NOT_VERIFIED` |
| API Key 存哪 | iOS Keychain（SecureStore） |
| JME Token 存哪 | iOS Keychain；JME 侧 `data/.jme_token` |
| JME 默认监听 | `127.0.0.1:8777`（仅回环） |
| 有 TLS 吗 | **没有**；本机 HTTP；真机 LAN 测试也是 HTTP |
| 有 CORS 吗 | 默认关闭；仅显式 `JME_CORS_ORIGINS` 时开启 |
| P1 统一治理启用了吗 | **默认关闭** |
| 签名密钥安全吗 | **不安全**：历史泄露，未轮换 |
| 能宣称“安全验收通过”吗 | **不能** |

---

## 2. 威胁模型（当前实际）

| 威胁 | 现状 | 后果 |
|---|---|---|
| 手机丢失 / 被他人解锁 | Keychain 受 iOS 保护；App 无独立锁 | 可读聊天、可用已存 Key；`security.app_lock_enabled` 仅 seed，未实现 |
| 局域网他人访问 JME | 默认回环；LAN 测试需显式开关 + 防火墙 | 若开启 LAN 且 Token 泄露，可读写记忆 |
| 恶意 App / 本机进程 | JME 本机 HTTP；Token 文件在 `data/` | 同机进程可读 Token/DB（OS 权限边界） |
| 模型服务商 | 请求包含必要上下文 | 服务商按其政策记录；不可控 |
| Prompt 注入 | 无工具执行，影响有限；记忆内容被标注为不可覆盖系统规则 | 仍可能诱导错误回答；不执行模型指令 |
| 凭证误入记忆 | 抽取前凭证扫描；命中只写去标识事件 | 降低风险；不是绝对 |
| PII 入记忆 | PII 候选 `HOLD` / `PENDING_AUTHORIZATION`；fail-closed | 当前无放行路径；不会静默写入 |
| 直写接口绕过审批 | POST/PATCH 默认关；DELETE/forget 需申请；import 默认关 | 关闭时不可用；开启需负责人 |
| 已审批记忆被改写 | JW-03 保护 + 唯一 approve 路径 | PATCH 桥接已删除；内部 scope 白名单 |
| 签名密钥泄露 | 历史 commit `2d05c68` 可取证 | 可伪造旧 grant/principal；**未轮换** |
| 派生模块越权 | JMR 只读投影；JKG/JPA 未实现 | 代码层约束；进程内隔离不足 |
| 迁移/初始化被滥用 | 四入口 `MigrationBlocked`；启动零连接 | 安全 fail-closed；但新环境无法建库（A-01） |

---

## 3. 认证（Authentication）

### 3.1 共享 API Token

- JME 所有 `/api/v1/*`（除 `/health`）要求 `X-API-Token` 或 `Authorization: Bearer`。
- Token 来源：
  - `JME_API_TOKEN` 环境变量；否则
  - `jme/data/.jme_token`（首次启动生成，`secrets.token_urlsafe(32)`，POSIX 0600；Windows 无 POSIX 位）。
- 比较：`hmac.compare_digest`，避免计时攻击。
- 日志：`core/logging.py` 对 Token 脱敏；错误不回显 Token。
- **Token 证明的是“持有客户端”，不是“某个自然人”。**

### 3.2 App 侧密钥

| 密钥 | 存储 | Key 名 | 说明 |
|---|---|---|---|
| Provider API Key | iOS Keychain | `jarvisai.apikey.<provider_id>` | 唯一允许 import `expo-secure-store` 的模块 |
| JME Token | iOS Keychain | `jarvisai.jme.token` | 与 Provider Key 隔离 |

规则：

- 不进 SQLite、Zustand 持久化、日志、测试快照、错误信息。
- 删除 Provider 时同步删 Key。
- `maskKey()` 只用于 UI 脱敏显示。
- `assertNoSecret()` 防御性检查错误输出。
- 换机/卸载会丢失，需重新录入。

### 3.3 服务端签名密钥

- 位置：`JME_P1_GRANT_KEY`（hex ≥32 字节）或 `<data_dir>/.p1_grant_key`（32 bytes，原子写，0600）。
- 用途：`TrustedPrincipal.mac`、`SignedGrant.signature`、`content_fingerprint` 域分离。
- **绝不**由 `api_token` 派生（P0-1 修复）。
- **历史泄露**：`jme/.p1_grant_key` 在 commit `2d05c68` 中，已推送；当前树已删，历史仍在。未轮换。见 `KNOWN-ISSUES.md` A-02。

---

## 4. 授权（Authorization）

### 4.1 当前实际的授权层

| 层 | 是否存在 | 作用 |
|---|---|---|
| 共享 Token | 是 | 认证客户端；不是人员/角色 |
| 内容门禁 `assert_writable` | 是 | 凭证/PII 内容扫描，不是访问控制 |
| JW-01 遗忘申请 | 是 | 创建/批准分离 + 一次性 token |
| JW-03 修改申请 | 是 | 已审批记忆受保护字段 + 一次性 token |
| JW-02 生命周期开关 | 是 | import/merge/review/resolve 的进程级开关 |
| P1 统一治理 | 代码存在，默认关 | TrustedPrincipal + SignedGrant + 三层门 + 审计 |
| 人员级角色/能力 | **否** | 没有用户、角色、设备身份 |
| 工具/外部操作授权 | **否** | 没有工具执行器 |

### 4.2 P1 签名授权（代码现状）

- `TrustedPrincipal`：`subject_id` / `principal_type` / `grants` / `issued_at` / `key_version` / `mac`；HMAC-SHA256。
- `SignedGrant`：覆盖 grant_id、subject、operation、object_ref、grants、task_id、run_id、nonce、issued_at、expires_at、key_version、scheme；一次性 `CONSUMED`；TTL 默认 300s。
- 验证失败一律拒绝并写 DENIED 审计。
- **接入边界**：`ApprovalService` 的 `SENSITIVE_PII` 双授权未接 `AUTH_PASSED`；审批事件仍 `NOT_VERIFIED`。
- 治理默认关；启用需完整影响评估。

### 4.3 三层写入闸门（治理激活时）

| 层 | 位置 | 覆盖 |
|---|---|---|
| ORM 事件门 | `models.py` `before_insert/before_update` | ORM 路径 |
| Engine 门 | `p1_gate.py` `before_cursor_execute` | raw SQL / Core / bulk |
| DBAPI 门 | `p1_gate.py` `set_authorizer` | 触发器 / raw connection / DDL |

边界：

- 只保护 `memory_records` / `memory_candidates`；派生表（summaries/corrections/merges/p1_tasks）不在三层门内，需自行扫描/审计。
- 进程内任意 Python 可绕过；`assert_read_only()` 不是隔离证据。
- 生产部署硬前置：独立只读查询进程 + OS 只读句柄；未实现。

### 4.4 JPA 权限级别（仅规格）

- L0 被动响应、L1 主动分析、L2 建议卡片（进入现有审批）。
- L3–L5 禁止，不开放自主外部执行。
- 当前零代码；不要把“提示词里的主动程度”当成 JPA。

---

## 5. 数据保护

### 5.1 传输

- App → Provider：HTTPS（除非 Custom Provider 显式允许 HTTP，仅本机联调）。
- App → JME：HTTP；默认回环；LAN 测试也是 HTTP。
- JME → LLM（可选）：按配置的 Base URL；默认未配置。
- **没有自有 TLS/网关**；LAN 模式下同网段可嗅探/中间人风险由用户承担。

### 5.2 静态

| 数据 | 位置 | 保护 |
|---|---|---|
| 聊天/Provider/Persona/账本 | App SQLite | iOS 应用沙箱；无 SQLCipher |
| 记忆/候选/审计 | JME SQLite | OS 文件权限；无加密 |
| 向量 | Qdrant 文件 | OS 文件权限 |
| API Key / JME Token | Keychain | iOS 保护 |
| 服务端签名密钥 | 文件/env | 0600（POSIX）；Windows 无 POSIX 位 |
| 备份 | 文件 | JME 脚本明文 SQLite；App 未实现加密备份 |

### 5.3 日志与错误

- Token/Key 脱敏；错误不回显请求体、SQL、路径。
- 聊天日志只记元数据（provider/model/conversation/timing/usageSource），不记正文/Key。
- 生产构建（`!__DEV__`）日志静默。
- JME 日志对 Token 脱敏；但审计 `detail_json` 仍可能含业务内容，需按数据保护对待。

### 5.4 凭证/PII 扫描

`core/sensitive.py` + `core/security_gate.py`：

- 凭证类别：私钥块、JWT、OpenAI 风格 key、GitHub token、AWS key、Slack token、Bearer、password/api_key/secret 赋值等。
- PII：身份证、银行卡、手机号、邮箱等。
- 凭证命中 → BLOCK，只写 `block_events`（不存原值/摘要）。
- PII 命中 → 候选 `PENDING_AUTHORIZATION` / HOLD；需要 `USER_APPROVAL + SENSITIVE_PII`；当前无放行路径。
- 扫描是 fail-closed；异常 → DENY/HOLD。

### 5.5 隐私表述

必须说：

> 数据默认本地持久化；发起模型请求时，App 会把必要的对话上下文发送给用户选择的模型服务商。

禁止说：

- “所有数据都只在本机”
- “数据绝不离开设备”

---

## 6. 部署与暴露面

| 项 | 默认 | 风险 |
|---|---|---|
| JME 绑定 | `127.0.0.1` | 仅本机 |
| `JME_ALLOW_REMOTE` | 0 | 显式开启才可非回环 |
| `JME_LAN_TEST` | 0 | 开启后 0.0.0.0 + `/api-test`；需管理员防火墙；测试后必须 stop |
| CORS | 空 | 默认关闭；显式 origins 才开 |
| 防火墙 | 需脚本创建 | 仅 Private + 指定子网 |
| 仓库可见性 | `[待核实]` | 若 public，密钥泄露后果更严重 |
| 生产服务 | 本次未启动 | 不能推断生产暴露面 |

---

## 7. 明确不能宣称的事

1. 不能宣称“人员级身份认证已完成”。
2. 不能宣称“所有原始记忆写入都经过统一治理”——治理默认关闭；即使开启也有进程内边界。
3. 不能宣称“P1 治理已生产启用”。
4. 不能宣称“签名密钥安全”——历史泄露未轮换。
5. 不能宣称“审计不可伪造”——P1 AuditBus 字段齐备不等于密码学完整。
6. 不能宣称“JMR/JKG/JPA 已安全接入”——它们未接入。
7. 不能宣称“测试通过 = 安全验收通过”。
8. 不能宣称“数据绝不离开设备”。
9. 不能宣称“已修复 RK-01”而不看冻结条款与运行时事实的冲突。
10. 不能宣称“新环境可安全部署”——A-01 初始化路径缺失。

---

## 8. 安全待办（按优先级，均需授权）

| 优先级 | 事项 | 说明 |
|---|---|---|
| P0 | 轮换 `p1_grant_key` + `key_version` | 唯一已确认真实泄露；使旧 grant 失效 |
| P0 | 新环境初始化安全方案 | 空库单事务、静态白名单、拒绝已有库；或明确只支持恢复 |
| P0 | 人员身份 / 003-C 接入审批 | 设备/交互级授权；接 `AUTH_PASSED`；PII 双授权 |
| P1 | P1 治理启用影响评估 | 开开关前跑全量 + 启用态 HTTP + 成本/任务/审计 |
| P1 | 独立只读查询进程 | 生产硬前置；OS 只读句柄 |
| P1 | 审计完整性（HMAC 链/独立校验） | 当前可伪造 |
| P1 | 备份加密 | App 未实现；JME 明文备份 |
| P2 | App 应用锁 / 生物识别 | seed 有开关，未实现 |
| P2 | TLS / 证书 | 当前本机 HTTP |
| P2 | 密钥轮换演练 / 多进程一致性 | 未做 |
| P3 | DDL 白名单扩展（VIEW/ANALYZE/VTABLE） | P1 纵深防御 |

---

## 9. 安全检查清单（接手/发布前）

- [ ] `git log --all -- jme/.p1_grant_key` 确认泄露 commit；决定是否轮换。
- [ ] `git status` 确认没有密钥/DB/Token 被加入索引。
- [ ] `node scripts/check-secrets.mjs`（已知基线有大量测试假 token，需看增量）。
- [ ] JME 默认绑定回环；LAN 测试后 `stop_lan_test.ps1`。
- [ ] `JME_P1_GOVERNANCE_ENABLED` 保持 0，除非完成影响评估。
- [ ] 所有审批/遗忘/修改审计仍标 `NOT_VERIFIED`（不要伪造成 PASSED）。
- [ ] 已审批记忆的 PATCH 仍 403；旧桥接头 403。
- [ ] `/import`、`POST/PATCH /memories` 仍默认关。
- [ ] 备份文件不入 Git；备份加密策略明确。
- [ ] 不在报告中写“安全验收通过”。

---

*安全结论以代码、配置、测试和已知报告为准；任何“已修复”必须有可复现证据。*
