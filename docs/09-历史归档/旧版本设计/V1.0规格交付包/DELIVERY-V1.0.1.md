# JarvisAI V1.0.1 技术规格交付说明

> 生成日期：2026-11-09
> 版本：V1.0.1（第二轮审查修订）
> 状态：架构与技术文档阶段完成。**未创建业务代码，未调用真实付费 API。**
> 原 V1.0 交付包保留在 `deliverables/`，本版本不覆盖原文件。

---

## 1. 本版本修订内容

| 编号 | 修订 | 原因 | 影响文件 |
|---|---|---|---|
| 1 | 预算周期月份只允许 01–12 | 原 CHECK 允许 `2026-00`、`2026-13`、`2026-19` | `v1_init.sql`、`03`、`verify_v1_schema.mjs`、`09` |
| 2 | V1 取消所有自动重试 | `fetch` 异常无法可靠区分“未发出”与“已发出但响应丢失”；重发可能重复计费而本地只记一次 | `04`、`06`、`09`、`10`、`12`、`v1_init.sql` |
| 3 | 明确“一次用户请求 = 一条流水” | 原 SQL 注释“每次尝试一行”与 API“自动重试只结算一次”冲突 | `v1_init.sql`、`03`、`04`、`06` |
| 4 | 隐私边界改写 | 原 PROJECT 写“全部数据落在本机”，不准确 | `PROJECT.md`、`01`、`08`、`README.md` |
| 5 | 备份默认加密 | 原 PROJECT 写“可选加密”，与安全设计不统一 | `PROJECT.md`、`01`、`03`、`07`、`08` |
| 6 | Expo SDK 锁定规则 | 不得一边锁 SDK 58，一边无条件使用 latest 模板 | `01`、`10`、`11`、`12`、`DEVELOPMENT.md` |
| 7 | 四个 Tab 统一 | 原 PROJECT P1 写“三个页面” | `PROJECT.md`、`12` |
| 8 | Provider 路径与能力可配置 | 不假定所有供应商兼容 `/models`、`/chat/completions`、SSE、usage、`max_tokens` | `v1_init.sql`、`contracts`、`01`、`03`、`04`、`09`、`10`、`12` |
| 9 | LongCat / OpenCode Go 统一走 Custom Provider | 不内置未核实的模型 ID、价格、路径与能力 | `01`、`04`、`12` |
| 10 | Responses API 明确为 V1 不支持 | 避免误以为兼容 Responses 协议 | `PROJECT.md`、`01`、`04` |

---

## 2. 数据库修订

### 2.1 预算周期

```sql
CHECK ((ledger = 'dev' AND period_key = 'once')
    OR (ledger = 'runtime'
        AND period_key GLOB '[0-9][0-9][0-9][0-9]-[0-1][0-9]'
        AND CAST(substr(period_key, 6, 2) AS INTEGER) BETWEEN 1 AND 12))
```

新增测试：

- 接受：`2026-01`、`2026-06`、`2026-12`
- 拒绝：`2026-00`、`2026-13`、`2026-19`

### 2.2 Provider 能力字段

新增：

- `chat_completions_path`：默认 `/chat/completions`，必须以 `/` 开头
- `models_path`：默认 `/models`，必须以 `/` 开头
- `supports_usage`：默认 1；为 0 时一律按本地估算记账

保留并按需配置：

- `supports_stream`
- `supports_stream_usage`
- `supports_models_endpoint`
- `max_tokens_field`（在 `models` 表）
- `thinking_mode`（在 `models` 表）
- `supports_temperature`（在 `models` 表）

### 2.3 流水规则

- 每次尝试一行，不得合并。
- V1 不自动重试，因此一次用户请求 = 一次尝试 = 一行流水。
- `attempt_no` 在 V1 恒为 1；手动重试是新请求，新流水。
- 未来若引入协议级重试，每次尝试必须单独一行、单独计费，预留覆盖全部尝试。

---

## 3. 网络错误重试结论

**V1 不自动重试任何请求。**

原因：

1. `fetch` 抛出异常时，客户端无法可靠判断请求是否已经到达服务商。
2. 如果服务商已处理并计费，而客户端重发且本地只记一次，会导致本地费用少于可能实际费用。
3. 无法可靠区分时，按最保守策略处理：不自动重试，网络错误按预留额计入。

用户手动重试：

- 重新路由、重新门禁、新预留、新流水。
- 首次请求与手动重试各保留一条流水，账本只多不少。

---

## 4. 隐私与备份

### 4.1 隐私边界

- 本地持久化：会话、消息、记忆、账本、设置、Key。
- 外部传输：模型请求会把必要的 system 提示词、最近消息、可能注入的记忆、模型 ID 与输出设置发送给用户选择的服务商。
- 不自建服务器、不云同步、不做账号。
- 用户可查看服务商 Base URL，并对自定义服务商的信任负责。
- 不再使用“所有数据只在本机”的表述。

### 4.2 备份

- 默认 AES-256-GCM 加密。
- 明文导出必须主动选择并勾选风险确认，未勾选时不可导出。
- API Key 不在备份中；恢复后需要重新录入。

---

## 5. SDK 锁定与页面数量

### 5.1 SDK

1. P1 先记录 iPhone 上 Expo Go 实际支持的 SDK。
2. 若支持 SDK 58，则锁定 58；否则锁定其支持的最新稳定版。
3. 使用对应官方模板，不无条件使用 `create-expo-app@latest`。
4. 提交 `package.json` 与 `package-lock.json`。
5. 升级 SDK 必须单独任务并经用户确认。

### 5.2 页面

统一为四个 Tab：

- 对话
- 记忆
- 成本
- 设置

模型、流水、备份等作为二级页面，不增加第五个 Tab。

---

## 6. Provider 扩展

V1 只保留 `openai_chat` 协议。DeepSeek、OpenAI、LongCat、OpenCode Go 的接入方式：

| 供应商 | 接入方式 | 说明 |
|---|---|---|
| DeepSeek | `vendor_preset = deepseek` | 预置地址、路径、能力、峰谷规则；仍需实际验证 |
| OpenAI | `vendor_preset = openai` | 地址、模型、价格、参数待验证 |
| LongCat | `vendor_preset = custom` | 不内置模型 ID、价格、路径、能力 |
| OpenCode Go | `vendor_preset = custom` | 不内置模型 ID、价格、路径、能力 |
| 其它兼容服务 | `vendor_preset = custom` | 逐项配置并验证 |

逐项能力：

- 对话路径
- 模型列表路径
- 是否支持模型列表
- 是否支持流式
- 是否返回 usage
- 流式是否返回 usage
- 输出上限字段
- 思考模式
- temperature
- 鉴权方式（V1 默认 Bearer；非 Bearer 必须实测）

Responses API：**V1 不支持**。

---

## 7. 测试结果

2026-11-09 实际运行：

| 检查 | 命令 | 结果 |
|---|---|---|
| 数据库自检 | `node docs/spec/schema/verify_v1_schema.mjs` | **42 项全部通过** |
| 类型契约 | TypeScript 5.9.3 严格模式编译 | **0 error** |
| 文档结构 | 44 个任务、13 份 Markdown | **0 问题** |
| 文档链接 | 21 份 Markdown、9 个链接 | **0 断链** |

数据库测试从 33 项增加到 42 项，新增 9 项：

- 自定义 Provider 路径与能力可配置（1）
- 对话路径必须以 `/` 开头（1）
- 模型列表路径必须以 `/` 开头（1）
- `2026-01` / `2026-06` / `2026-12` 接受（3）
- `2026-00` / `2026-13` / `2026-19` 拒绝（3）

非法数据拒绝用例从 14 个增加到 19 个。

---

## 8. 仍存在的风险

| 风险 | 说明 | 处理阶段 |
|---|---|---|
| Expo Go SDK 兼容性 | 尚未在 iPhone 上确认 | P1 |
| iOS FTS5 trigram | Node 通过，真机未验证 | P2 |
| `VACUUM INTO` | Node 通过，expo-sqlite 未验证 | P2/P6 |
| 独占事务并发 | 真机未验证 | P4 |
| 网络错误是否已计费 | 无法可靠判断，V1 用“不重试 + 保守计费” | P3/P4 |
| LongCat / OpenCode Go 能力 | 路径、鉴权、SSE、usage、max_tokens 未验证 | P3 |
| OpenAI 模型与价格 | 未核实 | P3 |
| GPT-6.1 Sol | 未核实到该名称 | 立即 |
| EAS 免费证书安装 | 未验证 | P7 |
| PBKDF2 性能 | Hermes 耗时未测 | P6 |

完整清单见 `docs/spec/12-技术风险与待确认事项.md`。

---

## 9. 是否建议冻结 V1.0.1

**建议冻结 V1.0.1 作为 P1 开发基线**，理由：

1. 必须修复的 3 项已完成，并有可执行测试。
2. SQL、TypeScript 契约、文档三者已同步。
3. 数据库自检 42 项通过，类型契约 0 error。
4. 剩余风险集中在“真机/供应商验证”，属于 P1–P3 的实施验证，不再是文档设计缺口。

**冻结前建议用户确认**：

1. Expo Go 实际支持的 SDK 版本。
2. 是否初始化 Git 并开始 P1。
3. 是否接受“不自动重试、手动重试为新请求”的策略。
4. 是否接受 LongCat / OpenCode Go 统一走 Custom Provider。

---

## 10. 包内容

```
JarvisAI-V1.0.1-Spec/
├── DELIVERY-V1.0.1.md
├── README.md
├── JarvisAI-V1.0.1-Spec-Full.md
├── JarvisAI-V1.0.1-Spec-Core.md
├── docs/
│   ├── PROJECT.md
│   ├── CHANGELOG.md
│   ├── DEVELOPMENT.md
│   └── spec/
│       ├── README.md
│       ├── 01–12
│       ├── schema/v1_init.sql
│       ├── schema/verify_v1_schema.mjs
│       └── contracts/jarvis-contracts.d.ts
```

原 V1.0 文件保留：

- `JarvisAI-V1.0-Spec.zip`
- `JarvisAI-V1.0-Spec-Full.md`
- `JarvisAI-V1.0-Spec-Core.md`
- `DELIVERY.md`
