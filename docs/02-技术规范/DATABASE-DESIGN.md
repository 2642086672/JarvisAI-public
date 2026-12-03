# 数据库设计

> 基线：2026-11-17，HEAD `71311ed`。
> 本文区分三套存储：**JME SQLite（长期记忆权威）**、**App SQLite（手机本地状态）**、**Qdrant（可重建向量索引）**。
> 相关：[`MEMORY-SYSTEM.md`](../03-功能模块/Memory/MEMORY-SYSTEM.md)、[`API-REFERENCE.md`](./API-REFERENCE.md)、[`SECURITY-AND-PERMISSIONS.md`](./SECURITY-AND-PERMISSIONS.md)

---

## 1. 三套存储的边界

```mermaid
flowchart LR
  subgraph App["App SQLite（expo-sqlite）"]
    A1["conversations / messages"]
    A2["providers / models / model_prices"]
    A3["budget_periods / api_usage_logs / budget_reservations"]
    A4["personas / app_settings"]
    A5["memories / memory_candidates\n（v1 遗留，当前 UI 不写）"]
  end
  subgraph JME["JME SQLite（jme/data/jme.db）"]
    J1["memory_records\n唯一权威记忆"]
    J2["memory_candidates / approval_events / audit"]
    J3["生命周期派生表"]
    J4["P1 治理表 / JW 申请单表"]
  end
  Q[("Qdrant 本地文件\n向量，可重建")]

  App -->|"HTTP + Token"| JME
  JME --> Q
```

**硬边界：**

- App 的 `memories` 表不是 JME 权威库；当前记忆 Tab 读 JME，不读本地 `memories`。
- Qdrant 不是事实来源；SQLite 写入成功后向量失败不回滚已提交结论。
- JME 的 `memory_records` 只能经审批/受控修改/内部合法流程写入；JMR/JKG/JPA 不得直写。

---

## 2. JME SQLite

### 2.1 版本与迁移

| 项 | 事实 |
|---|---|
| 文件 | `jme/data/jme.db`（本地开发） |
| 版本事实来源 | `schema_migrations` 表，当前 `[1,2,3,4,5,6]` |
| `PRAGMA user_version` | 当前为 0；JME 不使用它作为版本来源（App 端才用） |
| 核心迁移 | `MIGRATIONS` 冻结在 v6；**不得新增 v7** |
| 迁移执行入口 | `apply_pending()` / `initialize()` / `rollback_v6()` / `initialize_database()` 全部抛 `MigrationBlocked`；启动不建库 |
| 新环境 | 无受支持从零建库路径（见 `KNOWN-ISSUES.md` A-01） |
| 独立版本线 | JW-01 `memory_forget_requests`、JW-03 `memory_modification_requests`、P1 `p1_tasks` / `p1_task_events` 各自用 `system_settings` 标记 + `CREATE ... IF NOT EXISTS` |
| 当前表数 | 32（本次只读 `sqlite_master` 统计） |

### 2.2 核心表（v1–v6）

```mermaid
erDiagram
  MEMORY_SOURCES ||--o{ MEMORY_RECORDS : source_id
  MEMORY_RECORDS ||--o{ MEMORY_AUDIT_LOGS : memory_id
  MEMORY_RECORDS ||--o{ MEMORY_SUMMARIES : "memory_ids_json (logical)"
  MEMORY_RECORDS ||--o{ MEMORY_CORRECTIONS : "memory_id_a/b"
  MEMORY_RECORDS ||--o{ MEMORY_MERGES : "merged_memory_ids_json"
  MEMORY_RECORDS ||--o{ MEMORY_ARCHIVE_RECORDS : memory_id
  MEMORY_RECORDS ||--o{ MEMORY_LIFECYCLE_REVIEWS : memory_id
  MEMORY_CANDIDATES ||--o{ APPROVAL_EVENTS : candidate_id
  MEMORY_CANDIDATES ||--o| MEMORY_RECORDS : "source_candidate_id"

  MEMORY_RECORDS {
    string id PK
    string memory_type
    text content
    text summary
    float importance
    float confidence
    string status
    string source_id FK
    string created_at
    string updated_at
    string accessed_at
    string expires_at
    text metadata_json
    text search_text
    string vector_status
    string vector_updated_at
    string forgotten_at
    text forget_reason
    string merged_into
    string source_candidate_id
  }
  MEMORY_CANDIDATES {
    string id PK
    string conversation_id
    string source_id FK
    string memory_type
    text content
    string status
    string duplicate_of
    string conflicts_with
    string extraction_engine
    string scan_status
    int decision_version
    text content_fingerprint
    string ruleset_version
    text required_grants_json
    string message_id
    string turn_id
    string final_result
  }
  MEMORY_SOURCES {
    string id PK
    string source_type
    string source_name
    text uri
  }
  MEMORY_AUDIT_LOGS {
    string id PK
    string memory_id
    string action
    string actor
    text detail_json
    string created_at
  }
```

#### 2.2.1 `memory_records`

- 20 列：`id`、`memory_type`、`content`、`summary`、`importance`、`confidence`、`status`、`source_id`、`created_at`、`updated_at`、`accessed_at`、`expires_at`、`metadata_json`、`search_text`、`vector_status`、`vector_updated_at`、`forgotten_at`、`forget_reason`、`merged_into`、`source_candidate_id`。
- `status`：`ACTIVE` / `ARCHIVED` / `DELETED` / `MERGED`。
- `memory_type`：`PROFILE` / `SEMANTIC` / `EPISODIC` / `PROJECT` / `WORKING` / `REFLECTION`。
- `source_candidate_id`：只由候选审批写入；非 NULL 即“已审批记忆”，受 JW-03 保护。
- 软删除：`status=DELETED` + `forgotten_at` / `forget_reason`，不物理删除。

#### 2.2.2 `memory_candidates`

- 候选不是正式记忆；只有 `PENDING` 可审批。
- `scan_status`：`SCANNED` / `LEGACY_UNSCANNED` 等；历史行 `LEGACY_UNSCANNED` 不得未重扫直接批准。
- `required_grants_json`：如 `["USER_APPROVAL"]` / 含 `SENSITIVE_PII`。
- `content_fingerprint`：审批时校验内容未被替换。
- `final_result`：如 `MANUALLY_APPROVED`。

#### 2.2.3 生命周期派生表

| 表 | 作用 | 关键字段 |
|---|---|---|
| `memory_summaries` | 跨记忆总结草稿/审核 | `status` PENDING/CONFIRMED/REJECTED、`memory_ids_json`、`engine` |
| `memory_corrections` | 冲突纠正 | `memory_id_a/b`、`chosen_memory_id`、`before_state_json`/`after_state_json` |
| `memory_merges` | 合并 | `target_memory_id`、`merged_memory_ids_json`、`new_content`、`status` |
| `memory_archive_records` | 归档/恢复记录 | `previous_status`、`archived_at`、`restored_at` |
| `memory_lifecycle_reviews` | 过期复核 | `review_type`、`action`、`previous/new_expires_at` |

#### 2.2.4 安全/审计表（v6）

| 表 | 作用 |
|---|---|
| `approval_events` | 候选审批事件：decision、actor_label、authentication_level、授权验证结果、事务/操作结果 |
| `block_events` | 凭证命中的去标识记录（不含原值/摘要） |
| `extraction_events` | 非候选结果（IGNORE/DUPLICATE/CONFLICT 等） |
| `grants` | 签名 grant 持久化（P1） |
| `device_registry` / `pairing_codes` | 设备/配对预留（003-C） |
| `memory_rejections` | 拒绝记录 |
| `secret_key_versions` | 密钥版本预留 |

#### 2.2.5 独立版本线表

| 表 | 版本键 | 安装时机 | 说明 |
|---|---|---|---|
| `memory_forget_requests` | `jme.forget_schema_version` | 首次使用遗忘 API 惰性安装 | 状态 PENDING/APPROVED/EXECUTED/REJECTED/FAILED；PENDING 每记忆唯一 |
| `memory_modification_requests` | `jme.modification_schema_version` | 首次使用修改 API 惰性安装 | UPDATE/ARCHIVE/RESTORE/EXTEND；PENDING 每记忆唯一 |
| `p1_tasks` / `p1_task_events` | `p1.schema_version` | `install_p1_schema` 显式安装 | 任务状态机；默认治理关闭时不安装 |

> 这三组表**不在** `MIGRATIONS` v1..v6 中；不要把它们误认为 v7。它们的 DDL 只允许 `CREATE ... IF NOT EXISTS`，测试会校验。

### 2.3 当前本地数据快照（只读，2026-11-17）

| 表 | 行数 | 说明 |
|---|---:|---|
| `memory_records` | 172 | ACTIVE 169 / DELETED 3；类型：EPISODIC 28、PROFILE 17、PROJECT 54、SEMANTIC 73 |
| `memory_candidates` | 14 | 历史候选/审批样本 |
| `memory_sources` | 2 | 导入来源 |
| `memory_audit_logs` | 181 | 审计 |
| `memory_summaries` | 0 | 未使用 |
| `memory_corrections` | 0 | 未使用 |
| `memory_merges` | 0 | 未使用 |
| `memory_forget_requests` | 表不存在 | 未调用过遗忘 API |
| `memory_modification_requests` | 表不存在 | 未调用过修改 API |
| `p1_tasks` | 0（表存在） | 治理未启用 |
| `extraction_events` | 6 | 抽取非候选事件 |
| `approval_events` | 2 | 审批事件 |
| `block_events` | 0 | 无凭证命中 |

> 这些是本机开发库快照，不是生产数据，也不能代表新环境初始状态。

### 2.4 索引与 FTS

- v1：`idx_memory_records_type/status/created_at/updated_at/source`、`idx_memory_audit_memory`。
- v2：`memory_records_fts_zh`（外部内容表）+ 3 个同步触发器；`search_text` 存单字 + 二字组 + ASCII 词。
- v1 另有 `memory_records_fts`（content+summary，FTS5），是否启用取决于 SQLite 构建；中文检索走 `_zh` 表。
- v4：`vector_status` 索引 + `vector_index_meta`。
- v6：`uq_memory_records_candidate` 唯一索引（每个候选最多一条正式记忆）。

### 2.5 数据生命周期

| 操作 | 数据变化 | 是否可恢复 |
|---|---|---|
| 归档 | `status=ARCHIVED` + `memory_archive_records` | 可恢复（未审批记忆；已审批需申请单） |
| 合并 | 原记忆 `status=MERGED` + `merged_into`；生成新记忆 | 逻辑上可追溯，不可自动回滚 |
| 纠正 | 选中记忆内容改写 + `before/after_state_json` | 有前后快照，需人工 |
| 过期复核 | `expires_at` 延长/归档 + review 记录 | 可再审 |
| 遗忘 | `status=DELETED` + `forgotten_at/forget_reason`；向量尝试移除 | 软删除，不物理删；恢复需专门流程（当前无 UI） |
| 导入 | 新增 `memory_records` / sources | 可导出；默认关闭 |
| 备份 | SQLite 文件级备份 | 恢复需脚本 + `--force` |

---

## 3. App SQLite（expo-sqlite）

### 3.1 版本

- `CURRENT_SCHEMA_VERSION = 6`；`PRAGMA user_version` 从 0 到 6。
- 迁移文件：`src/services/database/migrations/v001Init.ts` … `v006Persona.ts`。
- v3 为了修改 `providers.vendor_preset` 的 CHECK 约束，执行了一次**整表重建**（`providers_v3` → rename）。这是 App 本地库的例外；JME 权威库仍禁止 drop 重建。
- 迁移在一个事务内执行；失败抛 `DatabaseMigrationError`；迁移后校验必需表和 `foreign_key_check`。

### 3.2 表清单

```mermaid
erDiagram
  PROVIDERS ||--o{ MODELS : provider_id
  MODELS ||--o{ MODEL_PRICES : model_id
  CONVERSATIONS ||--o{ MESSAGES : conversation_id
  BUDGET_PERIODS ||--o{ API_USAGE_LOGS : period_id
  BUDGET_PERIODS ||--o{ BUDGET_RESERVATIONS : period_id
  BUDGET_PERIODS ||--o{ BUDGET_OVERRIDES : period_id

  PROVIDERS {
    string id PK
    string name
    string vendor_preset
    string protocol
    string base_url
    string chat_completions_path
    string models_path
    int enabled
    int allow_insecure_http
    string service_type
    string preset_key
  }
  MODELS {
    string id PK
    string provider_id FK
    string api_model_id
    string display_name
    string role_tag
    int enabled
    int context_window_tokens
    int max_output_tokens
    string max_tokens_field
    int is_user_modified
  }
  MODEL_PRICES {
    string id PK
    string model_id FK
    string currency
    real input_price_per_mtok
    real output_price_per_mtok
    int effective_from
  }
  CONVERSATIONS {
    string id PK
    string title
    string model_id FK
    string ledger
    string memory_mode
    int is_archived
  }
  MESSAGES {
    string id PK
    string conversation_id FK
    int seq
    string role
    text content
    string status
    string model_id FK
  }
  API_USAGE_LOGS {
    string id PK
    string period_id FK
    string ledger
    string entry_source
    string request_status
    string usage_source
    int cost_micro_cny
    int input_tokens
    int output_tokens
  }
```

| 表 | 用途 | 当前是否被 UI 使用 |
|---|---|---|
| `app_settings` | 键值设置（主题、系统提示、默认模型、JME 设置、汇率） | 是 |
| `providers` | Provider 配置（不含 Key） | 是 |
| `models` | 模型配置与元数据 | 是 |
| `model_prices` | 价格版本（只追加） | 是 |
| `conversations` | 会话 | 是 |
| `messages` | 消息 | 是 |
| `budget_periods` | 账本周期（dev once / runtime 月） | 是（dev） |
| `api_usage_logs` | 调用流水 | 是（写入；成本页不读） |
| `budget_reservations` | 在途预留 | 是 |
| `budget_overrides` | 80% 临时解除（预留） | 否 |
| `personas` | 人格 | 是 |
| `memories` | v1 本地记忆（旧模型） | **否**；记忆 Tab 已改读 JME |
| `memories_fts` | 本地记忆 FTS | **否** |
| `memory_candidates` | v1 本地候选 | **否** |

> `memoryStore.ts` / `createDemoMemories()` / `costStore.ts` 是死代码，保留在磁盘但页面不再引用。不要误以为 App 本地还有一套在用的记忆库。

### 3.3 关键约束

- `api_usage_logs`：每次请求一行；`request_status` success/failed/aborted/interrupted；`usage_source` provider/estimated/reserved/manual/none；金额 micro-CNY。
- `budget_periods`：dev 的 `period_key='once'`；runtime 为 `YYYY-MM`，月份 01–12。
- `messages`：`seq` 会话内唯一；`role` user/assistant；`status` streaming/done/stopped/error。
- `providers` / `models` / `prices` 不含任何 Key 字段。
- 应用不保存请求体/响应体原文。

---

## 4. Qdrant 向量存储

| 项 | 值 |
|---|---|
| 位置 | `jme/data/qdrant/`（本地嵌入式文件） |
| 集合 | 默认 `memories`（`JME_QDRANT_COLLECTION`） |
| 维度 | 默认 512（FastEmbed bge-small-zh-v1.5 实际维度） |
| 模型 | `BAAI/bge-small-zh-v1.5`，缓存 `jme/data/models/` |
| 可重建 | 是；`POST /memories/index/rebuild` |
| 一致性 | `GET /index/consistency`、`POST /index/reconcile` |
| 权威性 | **否**；SQLite 写入成功后向量失败不回滚 |

降级路径：embedding 不可用或 Qdrant 未就绪 → 混合检索降级为 FTS5，响应标记 `degraded_to_fts=true`。

---

## 5. 迁移与兼容规则

### 5.1 JME（强制）

1. `MIGRATIONS` 保持 `[1..6]`，不得新增 v7；27 条启动安全用例断言最后版本为 6。
2. 新表/新列只能走独立版本线：
   - `system_settings` 版本键；
   - `CREATE TABLE IF NOT EXISTS` / `CREATE INDEX IF NOT EXISTS`；
   - 禁止 DROP / DELETE / UPDATE 既有行；
   - 惰性安装，不在启动路径。
3. 不得物理删除历史记忆；软删除保留行。
4. 迁移前必须有状态检查、迁移后结构检查、数据兼容测试、失败回滚、幂等测试。
5. 生产迁移必须单独审批；本次未执行任何迁移。

### 5.2 App（本地）

1. `PRAGMA user_version` 单步迁移；失败整个事务回滚。
2. 禁止 drop 数据库；v3 的 providers 重建是受控例外，需保留数据复制 + `foreign_key_check`。
3. 必需表校验：`conversations`、`messages`、`providers`、`models`、`api_usage_logs`、`personas`。
4. 版本高于支持版本 → `VERSION_TOO_NEW`，不自动降级。

---

## 6. 备份与恢复现状

| 对象 | 能力 | 位置 | 状态 |
|---|---|---|---|
| JME SQLite | 在线备份、校验、恢复、恢复前安全备份 | `jme/scripts/backup_db.py` / `restore_db.py` | 后端脚本可用；非 App 功能 |
| App SQLite | 无 | — | 仅占位页 `app/backup.tsx` |
| Qdrant | 可重建，无需备份 | `index/rebuild` | 可用 |
| 密钥 | 不备份 | SecureStore | 换机需重新录入 |
| 备份加密 | 设计为默认 AES-256-GCM | V1.0 规格 | **App 未实现**；JME 脚本是明文 SQLite 文件备份 |

> 不要把 JME 的脚本备份当成“App 已支持备份”。两者不是同一条产品链路。

---

## 7. 待核实

- 生产/其他机器的 JME 数据库版本与行数：未连接，`[待核实]`。
- `memory_records_fts`（非 `_zh`）在当前 SQLite 构建是否创建：取决于 FTS5 可用性；本次未逐表枚举虚表。
- 32 张表的具体清单：本次统计了数量与关键表，未在文档中逐表列出所有预留表（`device_registry` / `pairing_codes` / `secret_key_versions` 等为预留）。
- App 本地库当前实际行数：未读取手机数据库；`[待核实]`。

---

*数据库结构以 `jme/app/database/migrations.py`、`models.py`、`src/services/database/migrations/*` 为准。*
