# JarvisAI P1 · JME-3 自动记忆提取与初始记忆导入 — 交付报告

| 项目 | 内容 |
| --- | --- |
| 阶段 | JME-3（自动提取 + 初始记忆导入） |
| 开发类型 | 实际功能开发 |
| 交付时间 | 2026-11-10 |
| 服务版本 | `1.0.0` |
| Schema 版本 | `3`（`memory_candidates`） |
| 自动化测试 | 152 passed |
| 真实 HTTP 测试 | PASS（Windows，真实 SQLite） |
| iPhone 14 Pro 真机测试 | **PENDING_USER**（等待用户操作，见第 8 节） |
| Git 提交 | 未提交（按要求不提交 Git） |

---

## 0. 开发前处置

### 0.1 JME-2 备份

备份目录：`D:\JarvisAI\jme-backups\JME-2-pre-JME-3-20261110-190835\`

| 内容 | 说明 |
| --- | --- |
| `project/app`、`tests`、`scripts`、`data` | 源码与数据副本 |
| `project/requirements.txt`、`pytest.ini`、`.env.example`、`.gitignore`、`README.md` | 配置副本 |
| `database/jme-JME-2-backup.db` | sqlite3 备份 API 生成的一致性备份 |

### 0.2 Token

本轮报告不含任何真实 Token。JME-1 阶段泄露的 Token 已在 JME-2 轮换并失效。

---

## 1. 新增与修改文件

### 1.1 新增（核心）

| 文件 | 作用 |
| --- | --- |
| `app/core/sensitive.py` | 敏感信息规则识别与脱敏（12 类规则） |
| `app/core/dedup.py` | 重复 / 冲突检测（Jaccard、子包含、显著 token 重叠） |
| `app/services/llm/base.py` | `LLMProvider` 抽象、`LLMResult`、`LLMError` |
| `app/services/llm/openai_compatible.py` | OpenAI chat-completions HTTP 客户端（超时、401/429、错误不回显） |
| `app/services/llm/budget.py` | 30 天滚动预算，花费写入 `system_settings` |
| `app/services/llm/factory.py` | 未配置 LLM 时返回 `None` |
| `app/services/extraction/local.py` | 本地确定性提取引擎（分句、分类、置信度、重要度、闲聊过滤） |
| `app/services/extraction/prompt.py` | LLM prompt 构造与 JSON 解析 |
| `app/services/extraction/engine.py` | 提取编排、候选持久化、审批 |
| `app/services/initial_import.py` | 初始记忆导入（哈希 + 相似去重） |
| `app/repositories/candidate_repository.py` | `memory_candidates` 持久化 |
| `app/api/routes/extraction.py` | 提取与候选审批路由 |
| `app/api/routes/lan_test.py` | 受控局域网真机测试页 |
| `app/data/initial_memories.json` | 29 条整理后的用户初始长期记忆 |
| `scripts/import_initial_memories.py` | 初始记忆导入脚本 |
| `scripts/start_lan_test.ps1` | 受控 LAN 测试模式启动（防火墙规则） |
| `scripts/stop_lan_test.ps1` | 停止 LAN 测试并删除防火墙规则 |

### 1.2 新增（测试）

| 文件 | 覆盖 |
| --- | --- |
| `tests/test_extraction.py` | 解析、分类、置信度、重要度、敏感过滤、重复、冲突、审批、拒绝、来源关联、LLM 超时、预算、持久化 |
| `tests/test_extraction_api.py` | HTTP 层：认证、路由顺序、审批、拒绝、状态端点 |
| `tests/test_initial_import.py` | 导入、幂等、dry-run、元数据、可检索性、无敏感内容、近似去重 |

### 1.3 修改

| 文件 | 修改内容 |
| --- | --- |
| `app/database/migrations.py` | 新增迁移版本 3 |
| `app/database/models.py` | 新增 `MemoryCandidate` |
| `app/repositories/memory_repository.py` | 新增 `all_contents` |
| `app/core/errors.py` | 新增 `BudgetExceededError`、`ExtractionError` |
| `app/config.py` | LLM 与 LAN 测试配置项 |
| `app/container.py` | 新增 `extraction_engine` |
| `app/main.py` | 挂载提取路由、LAN 测试页条件注册 |
| `app/api/routes/__init__.py` | 导出 `extraction_router` |
| `README.md`、`.env.example` | JME-3 文档与配置样例 |

**未修改 JarvisAI 原有 React Native / Provider / Persona / ChatEngine 任何文件。**

---

## 2. 架构与接口说明

### 2.1 提取流程

```
POST /api/v1/memories/extract
  │
  ├─ 敏感信息扫描与脱敏（原始值不入库，仅记录类别）
  │
  ├─ 引擎选择
  │     mode=local → 本地确定性引擎
  │     mode=llm   → 必须有已配置 provider，否则 502
  │     mode=auto  → 有 provider 且预算允许 → LLM；否则本地
  │
  ├─ 重复 / 冲突检测（对照 memory_records + memory_candidates）
  │
  └─ 候选落库 memory_candidates
        敏感          → REJECTED（原因：sensitive content）
        重复          → REJECTED（duplicate_of 指向已有记忆/候选）
        置信度 ≥ 阈值 → APPROVED → 写入 memory_records
        其余          → PENDING（等待人工确认）
```

### 2.2 接口

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| POST | `/api/v1/memories/extract` | 提交对话，返回候选与统计 |
| GET | `/api/v1/memories/candidates` | 候选列表（status / memory_type / conversation_id / 分页） |
| GET | `/api/v1/memories/candidates/{id}` | 单条候选 |
| POST | `/api/v1/memories/candidates/{id}/approve` | 确认保存（写入 memory_records） |
| POST | `/api/v1/memories/candidates/{id}/reject` | 拒绝 |
| GET | `/api/v1/memories/extraction/status` | 引擎、provider、预算状态 |

全部需要 API Token；`/api-test` 页面仅 `JME_LAN_TEST=1` 时注册。

### 2.2 提取请求

```json
{
  "conversation": "我从事物流快运行业，负责省区客服质管和理赔工作。",
  "conversation_id": "conv-001",
  "source_id": "可选",
  "context": "可选补充上下文",
  "mode": "auto"
}
```

| 字段 | 必填 | 约束 |
| --- | --- | --- |
| `conversation` | 是 | 1–50,000 字符 |
| `conversation_id` | 是 | 1–255 字符 |
| `source_id` | 否 | 非空时校验来源存在 |
| `context` | 否 | ≤5,000 字符 |
| `mode` | 否 | `auto` / `llm` / `local`，默认 `auto` |

### 2.3 候选字段

`id`、`conversation_id`、`source_id`、`memory_type`、`content`、`summary`、
`importance`、`confidence`、`status`（PENDING/APPROVED/REJECTED）、
`duplicate_of`、`conflicts_with`、`extraction_engine`、`extracted_at`、
`decided_at`、`decided_by`、`reject_reason`、`sensitive_categories`、`metadata`。

### 2.4 敏感信息规则

| 类别 | 规则 |
| --- | --- |
| `private_key` | PEM 私钥块 |
| `jwt` | `eyJ...` 三段式 |
| `openai_key` | `sk-` 前缀长串 |
| `github_token` | `ghp_` / `gho_` / `ghu_` / `ghs_` / `ghr_` |
| `aws_access_key` | `AKIA` + 16 位 |
| `slack_token` | `xox?-` |
| `bearer_token` | `Bearer <长串>` |
| `credential_assignment` | `password=` / `api_key:` / `secret=` 等 |
| `id_card_cn` | 18 位身份证号 |
| `bank_card` | 16–19 位银行卡号 |
| `phone_cn` | 中国大陆手机号 |
| `email` | 邮箱地址 |

命中类别记入 `sensitive_categories`；内容在分类前已脱敏为 `[REDACTED]`。

### 2.5 重复与冲突判定

| 判定 | 条件 |
| --- | --- |
| 重复 | 归一化完全相同；互为子串；Jaccard ≥ 0.82；或较短文本 token 被覆盖 ≥ 65% |
| 冲突 | 共享 ≥ 2 个显著 token（或 1 个 ≥3 字符 ASCII 标识符），且整体相似度 ≤ 0.80 |

冲突候选保持 `PENDING` 并记录 `conflicts_with`，**绝不自动保存**，
旧记忆不被覆盖或删除。

---

## 3. 数据库迁移说明

迁移 `version=3, name=memory_candidates`：

| 变更 | 内容 |
| --- | --- |
| 新增表 | `memory_candidates`（18 列，含 `status`、`duplicate_of`、`conflicts_with`、`extraction_engine`、`decided_at/by`、`reject_reason`、`metadata_json`） |
| 外键 | `source_id → memory_sources(id) ON DELETE SET NULL` |
| 新增索引 | `idx_candidates_status`、`idx_candidates_conversation`、`idx_candidates_type` |

JME-1、JME-2 的表结构、索引、数据均未修改。

---

## 4. 初始用户记忆导入统计

数据源：`app/data/initial_memories.json`（29 条）
来源：`IMPORT` / `ChatGPT 历史长期记忆整理`（id `6462d61ef6294672b1fd54664d787c75`）

### 4.1 首次导入（真实库）

```
total entries: 29
imported: 29
skipped (identical): 0
skipped (similar): 0
by type:
  EPISODIC: 2
  PROFILE: 7
  PROJECT: 10
  SEMANTIC: 10
```

### 4.2 重复导入（幂等验证）

```
total entries: 29
imported: 0
skipped (identical): 29
skipped (similar): 0
```

第二次导入 0 条新增，29 条全部命中内容哈希被跳过，未产生重复。

### 4.3 类型分布（当前库）

| 类型 | 数量 |
| --- | --- |
| PROJECT | 12（10 条导入 + 2 条早期实测） |
| SEMANTIC | 12（10 条导入 + 2 条早期实测） |
| PROFILE | 7（全部导入） |
| EPISODIC | 2（全部导入） |

### 4.4 待确认标记

对可能过时的信息写入 `metadata.pending_confirmation=true`，例如：
Windows 开发环境、iPhone 14 Pro 真机、Expo Go、每月 100 元预算、
项目路径、项目进度。这些内容可被用户后续修改或删除。

---

## 5. 实际数据库中的记忆验证结果

```
schema version : 3
memories total : 33（ACTIVE 32 / DELETED 1）
initial_import : 29 条带 initial_import 元数据
sources        : CHAT / 用户访谈；IMPORT / ChatGPT 历史长期记忆整理
candidates     : APPROVED 1 / PENDING 1 / REJECTED 1
```

检索验证：

| 查询 | 命中 |
| --- | --- |
| `舟山` | 命中导入的 SEMANTIC 记忆 |
| `猫` | 命中导入记忆 + 实测审批记忆 |
| `物流快运` | 命中导入的 SEMANTIC 记忆 |

---

## 6. 自动化测试报告

```
152 passed, 1 warning in 13.36s
```

警告为 starlette/httpx 的 `TestClient` 弃用提示，不影响功能。

| 测试文件 | 覆盖要点 |
| --- | --- |
| `test_extraction.py`（31） | 解析、分类、置信度/重要度、敏感过滤、重复、冲突、自动保存、审批、拒绝、来源校验、LLM 超时回退、不可解析回退、预算阻断、预算记账、持久化、可检索 |
| `test_extraction_api.py`（9） | 401、提取、路由顺序、审批、拒绝、状态端点、非法 source |
| `test_initial_import.py`（7） | 导入、幂等、dry-run、元数据、可检索、无敏感内容、近似去重 |
| `test_health.py` / `test_system_info.py` / `test_auth.py` | JME-1 回归 |
| `test_memories_crud.py` / `test_memories_query.py` / `test_validation.py` | JME-1 回归 |
| `test_search.py` / `test_sources.py` / `test_audit_logs.py` / `test_archive.py` / `test_export.py` / `test_backup_restore.py` / `test_db.py` | JME-2 回归 |

所有测试使用 pytest `tmp_path` 下的独立临时数据库。

---

## 7. 真实 HTTP 测试报告（Windows）

服务：`python -m app`，`127.0.0.1:8777`，真实 SQLite（schema v3）。

| # | 测试项 | 结果 |
| --- | --- | --- |
| 1 | `GET /health` | PASS — `schema_version:3`，`database_connected:true` |
| 2 | 无 Token 访问 `/api/v1/memories` | PASS — `401` |
| 3 | 正确 Token 访问 | PASS — `200` |
| 4 | `GET /api-test`（未启用 LAN 模式） | PASS — `404`（页面未注册） |
| 5 | `POST /memories/extract` 中文对话 | PASS — 返回候选，`engine:local` |
| 6 | `GET /memories/candidates` | PASS — 返回 PENDING 候选 |
| 7 | `POST /candidates/{id}/approve` | PASS — `APPROVED`，记忆写入 `memory_records` |
| 8 | `POST /candidates/{id}/reject` | PASS — `REJECTED`，写入 `reject_reason` |
| 9 | `GET /memories/search?q=猫` | PASS — 命中已审批记忆 |
| 10 | 服务重启后记忆与候选持久化 | PASS — 33 条记忆、3 条候选均保留 |
| 11 | 未启用 LAN 时 `/api-test` 不暴露 | PASS — `404` |
| 12 | LAN 测试模式启动 | PASS — 防火墙规则创建、绑定 `0.0.0.0:8777` |
| 13 | iPhone 页面可达（本机验证） | PASS — `GET /api-test` → `200` |
| 14 | LAN 模式仍强制 Token | PASS — 无 Token `401`，有 Token `200` |
| 15 | LAN 模式关闭 | PASS — 防火墙规则删除、端口释放、恢复 loopback |

### 7.1 服务重启持久化实测

```
停止前：memories 33，candidates 3
重启后：GET /health → schema_version:3
        GET /memories?page_size=1 → total:32（ACTIVE，另 1 条为 JME-1 期软删除）
        GET /memories/search?q=猫 → 命中 2 条
        GET /memories/candidates?page_size=1 → total:3
        GET /memories/search?q=舟山 → 命中导入记忆
```

### 7.2 LAN 测试模式实测

```
[JME] Firewall rule 'JME-LAN-TEST-8777' created (Private profile, TCP 8777)
[JME] LAN URL (no token in the address): http://172.19.208.1:8777/api-test
[JME] Starting service on 0.0.0.0:8777
INFO:     Uvicorn running on http://0.0.0.0:8777 (Press CTRL+C to quit)
```

| 检查项 | 结果 |
| --- | --- |
| 局域网 IP 访问 `/health` | `200` |
| 页面 `/api-test` | `200` |
| 无 Token 调用 `/api/v1/memories` | `401` |
| 有 Token 调用 | `200` |
| 停止后防火墙规则 | `REMOVED` |
| 停止后端口 | 已释放 |

---

## 8. iPhone 14 Pro 真机测试记录

**状态：PENDING_USER — 尚未执行，等待用户操作。**

本报告不把电脑端测试结果当作真机结果。以下步骤需要用户在
iPhone 14 Pro（iOS 27.0.1 / Expo Go 58.0.5）上实际执行。

### 8.1 前置条件（已由开发方完成）

| 项 | 状态 |
| --- | --- |
| JME 服务可运行 | 完成 |
| 受控 LAN 测试模式脚本 | 完成（`start_lan_test.ps1` / `stop_lan_test.ps1`） |
| iPhone 测试页面 `/api-test` | 完成（移动优先，Token 手输、不进 URL） |
| 防火墙仅 Private 网络 + TCP 8777 | 完成 |
| API Token 仍然强制校验 | 完成 |

### 8.2 用户操作步骤

1. 在 Windows 上以**管理员身份**打开 PowerShell。
2. 执行：
   ```powershell
   cd D:\JarvisAI\jme
   $env:JME_LAN_TEST = "1"
   powershell -ExecutionPolicy Bypass -File .\scripts\start_lan_test.ps1
   ```
   记下脚本打印的 `http://<IP>:8777/api-test` 地址。
3. 确认 iPhone 与电脑处于**同一个私有局域网**（不要使用蜂窝网络）。
4. 在 iPhone Safari 打开该地址。
5. 在页面输入框填入 `D:\JarvisAI\jme\data\.jme_token` 文件内容（不要粘贴到
   URL、不要截图发到公开渠道）。
6. 依次点击：
   - `1. 连接健康检查`
   - `2. 验证 Token`（确认无 Token 返回 401）
   - `3. 执行记忆提取`（页面已预填中文对话）
   - `4. 刷新候选` → 对一条候选点 `确认保存`，另一条点 `拒绝`
   - `5. 搜索已保存的记忆`（关键词「舟山」）
7. 完成后在电脑执行：
   ```powershell
   powershell -ExecutionPolicy Bypass -File .\scripts\stop_lan_test.ps1
   ```
8. 把每一步的实际结果（成功/失败、错误提示）反馈给开发方。

### 8.3 待用户确认的测试项

| # | 测试项 | 状态 |
| --- | --- | --- |
| 1 | iPhone 能连接 JME 服务 | PENDING_USER |
| 2 | 未授权请求返回 401 | PENDING_USER |
| 3 | 正确 Token 可访问接口 | PENDING_USER |
| 4 | 提交中文对话内容 | PENDING_USER |
| 5 | 执行真实记忆提取 | PENDING_USER |
| 6 | 查看提取候选 | PENDING_USER |
| 7 | 保存一条记忆 | PENDING_USER |
| 8 | 搜索刚保存的记忆 | PENDING_USER |
| 9 | 修改或拒绝一条候选 | PENDING_USER |
| 10 | 检查重复记忆处理 | PENDING_USER |
| 11 | 服务重启后的记忆持久化 | PENDING_USER |
| 12 | 错误提示与断网表现 | PENDING_USER |
| 13 | 服务恢复 localhost 监听 | PENDING_USER（脚本已实测删除规则，真机流程待确认） |

### 8.4 阻塞说明

真机测试必须由用户在其物理设备上执行，开发方无法代为完成。
在用户反馈上述 13 项的实际结果之前，JME-3 的真机验收项保持
`PENDING_USER`，不标记为 PASS。

---

## 9. Token 与日志安全检查结果

| 检查项 | 结果 |
| --- | --- |
| 报告中不含真实 API Token | PASS — 扫描 `deliverables/reports/` 与 `jme/` 源码无命中 |
| `.jme_token` 文件权限 | PASS — 位于 `data/`，`.gitignore` 排除 |
| 日志脱敏过滤器 | PASS — `TokenRedactingFilter` 同时覆盖 JME Token 与 LLM API Key |
| LLM 错误响应不回显响应体 | PASS — 只返回 HTTP 状态码类别 |
| 提取内容中的 Token 被脱敏 | PASS — `test_sensitive_credentials_are_never_stored` |
| 初始记忆不含敏感内容 | PASS — `test_no_sensitive_content_is_imported` |
| `/api-test` 页面不含 Token | PASS — Token 由用户手输，仅存页面内存 |
| LAN 地址不含 Token | PASS — 脚本只打印 `http://<IP>:8777/api-test` |
| 未开放公网端口 | PASS — 防火墙规则仅 Private profile |

---

## 10. Git 状态

```
$ git status --short
?? jme/                    # 新增未跟踪目录（JME-1 + JME-2 + JME-3）
?? jme-backups/            # 各阶段备份
?? deliverables/reports/JarvisAI-P1-JME-3-Auto-Extraction-Report.md
```

按要求**未执行任何 Git 提交**，未执行 `reset`、`clean` 或强制 `checkout`。
JarvisAI 既有工作区的修改保持原样。

---

## 11. 已知问题

1. 本地提取引擎是规则/词典驱动，不是语义理解；对未覆盖的表达会漏提取或
   降低置信度。这是无 LLM 时的默认能力，已在文档中明确说明。
2. LLM 提取路径已实现但未用真实厂商验证：当前环境没有配置 API Key，
   本轮只验证了 provider 抽象、超时、错误回退、预算与解析逻辑（用测试
   double）。真实 provider 联调需要在配置 `JME_LLM_BASE_URL` /
   `JME_LLM_API_KEY` / `JME_LLM_MODEL` 后另行验收。
3. 冲突检测依赖显著 token 重叠，对同义不同词的表达（例如「方案 A」与
   「第一种做法」）可能漏判。阈值集中在 `app/core/dedup.py`，可调。
4. 初始记忆数据集本身存在 2 条语义重叠（SEMANTIC 工作事实与 EPISODIC 摘要、
   两条旅行记忆）。它们在首次导入时都被写入；当前的去重规则在**全新库**
   上会跳过其中 2 条（导入 27 条）。已有数据不做删除处理。
5. `memory_candidates` 只保留最近一次提取的对话摘要，不保存完整对话原文。
6. 审批为单人操作，没有审批审计的二次确认机制。
7. 候选数量上限 12（本地）/ 15（LLM），超长对话会被截断提取。

### 下一阶段建议（JME-4，不在本轮范围）

1. 接入 Qdrant 作为可重建的向量索引，SQLite 仍为唯一权威数据源。
2. 用真实中文分词器（jieba 等）替换 `app/core/search.py` 的 bigram 适配层。
3. 引入 Embedding 相似度替代 Jaccard，提升重复与冲突判定精度。
4. 增加候选批量审批与过期清理策略。

---

## 12. 交付结论

| 验收项 | 结论 |
| --- | --- |
| 从对话中提取结构化记忆 | PASS |
| 判断记忆类型、重要程度、置信度 | PASS |
| 过滤敏感信息 | PASS |
| 处理重复与潜在冲突 | PASS |
| 管理待确认记忆 | PASS |
| 整理后的用户初始记忆实际导入数据库 | PASS（29 条，幂等验证通过） |
| 真实 HTTP 测试 | PASS（Windows） |
| iPhone 14 Pro 真机测试 | **PENDING_USER**（步骤已提供，等待用户执行） |
| JME-1 / JME-2 功能保持正常 | PASS（152 项测试全通过） |