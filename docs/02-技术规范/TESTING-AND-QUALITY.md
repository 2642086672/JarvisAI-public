# 测试与质量

> 基线：2026-11-17，HEAD `71311ed`。
> 本文记录**本次实际执行**的测试、历史基线、已知失败与无法验证项。没有删除、跳过、修改或弱化任何测试。
> 相关：[`KNOWN-ISSUES.md`](../04-开发记录/问题台账/KNOWN-ISSUES.md)、`docs/spec/09-测试方案.md`、`jme/pytest.ini`

---

## 1. 测试框架

| 层 | 框架 | 位置 | 命令 |
|---|---|---|---|
| 后端 | pytest 9.x + `jme-p0-gate` pytest11 插件 | `jme/tests/`（47 个 `test_*.py`） | `./.venv/Scripts/python.exe -m pytest -q` |
| 前端单元/组件 | Jest 30.5.2 + jest-expo + RNTL 14.1.0（Node v24.19.0 / npm 11.17.0） | `tests/unit/` | `npx jest --runInBand` |
| 前端 DB/集成 | Jest + node:sqlite 适配器 | `tests/db/`、`tests/integration/` | 同上 |
| 类型 | TypeScript ~6.0.3 strict | 全仓 | `npx tsc --noEmit` |
| Lint | 未安装 ESLint | — | **BLOCKED** |
| CI | 无 `.github/workflows` | — | **无 CI** |

---

## 2.0 当前基线（2026-11-20 实跑）

> 本节是**当前**基线。下方 §2.1 起的 998/995/3 与 465/2/4 是 **2026-11-17 的现场记录**，保留为历史，不再代表现状。

| 项 | 结果 | 命令 |
|---|---|---|
| 后端全量 | **1546 收集 / 1546 通过 / 0 失败 / 0 跳过** | `cd jme && ./.venv/Scripts/python.exe scripts/run_tests.py` |
| 安全专项 | `collected=67 executed=67 passed=67 failed=0` | 同上（门禁自动执行） |
| 全量门禁 | `safety=27/27 remediation=40/40 total=1546 ok=True` | 同上（pytest11 插件输出） |
| 前端 Jest | **724 通过 / 4 跳过 / 0 失败**（86 files） | `npx jest --runInBand` |
| TypeScript | 0 错误 | `npx tsc --noEmit` |
| 后端规模 | 70 个 `test_*.py` / 1239 个 test 函数 | 目录统计 |

**FastEmbed 环境依赖**：`tests/test_embedding.py::test_fastembed_real_onnx_generation` 在
`BAAI/bge-small-zh-v1.5` 未缓存时 `pytest.skip`，而门禁把任何 skip 判为失败并 `exit 2`。
模型实际缓存在 `jme/data/models`，但测试未传 `cache_dir`，fastembed 默认查
`%TEMP%/fastembed_cache`。设置 `FASTEMBED_CACHE_PATH` 指向 `jme/data/models` 后即为
1546/1546。这是**环境性跳过**，不是代码缺陷（登记为 `GITSYNC-B03`）。

---

## 2.1 本次实测结果（2026-11-17 历史记录）

### 2.1 后端全量

```bash
cd D:/JarvisAI/jme
./.venv/Scripts/python.exe -m pytest -q --junitxml=../deliverables/evidence/docs-audit-backend.xml
```

结果：

```text
[P0-03A GATE(plugin)] forced=True safety=27/27 remediation=40/40 total=998 filters=none collect_only=False ok=True
[P0-03A GATE] forced=True collected=27/27 critical=19/19 remediation=40/40 filters=none
[P0-03A GATE RESULT] collected=67 executed=67 passed=67 failed=0 skipped=0
[P0-03A GATE(plugin)] RESULT collected=998 executed=998 passed=995 failed=3 skipped=0
```

| 指标 | 值 |
|---|---:|
| 收集 | 998 |
| 执行 | 998 |
| 通过 | 995 |
| 失败 | 3 |
| 跳过 | 0 |
| 用时 | 约 156s（JUnit `time="155.999"`） |
| 门禁 | 27/27 安全用例，40/40 整改用例，filters=none，ok=True |
| 退出码 | 1（因为 3 个失败） |

**3 个失败（全部 JMR，历史失败）：**

| # | 测试 | 失败摘要 |
|---|---|---|
| 1 | `tests/test_jmr_detectors.py::test_std1_duplicate_threshold_is_effectively_applied` | 宽松阈值下仍未把目标两条聚成重复簇（`assert any(...) == False`） |
| 2 | `tests/test_jmr_detectors.py::test_build_metadata_fixed_keys_and_extra` | `metadata_json` 缺少 `extra` 键（`KeyError: 'extra'`） |
| 3 | `tests/test_jmr_security.py::test_std9_pause_then_resume_succeeds` | 暂停后重启恢复，派生行计数增加（`memory_summaries 1 vs 0`、`corrections 3 vs 0`、`merges 1 vs 0`） |

**这 3 个失败不是本次文档任务引入**：JW-00 报告、JW-01/02/03 报告均记录同一组失败；JW-03 基线为 997/994/3，JW-03-R1 后为 998/995/3（新增测试后总数变化，失败项不变）。

### 2.2 前端类型检查

```bash
cd D:/JarvisAI
npx tsc --noEmit
```

结果：退出码 0，无输出。

### 2.3 前端 Jest 全量

```bash
npx jest --runInBand
```

结果：

```text
Test Suites: 1 failed, 1 skipped, 68 passed, 69 of 70 total
Tests:       2 failed, 4 skipped, 465 passed, 471 total
Time:        49.052 s
```

| 指标 | 值 |
|---|---:|
| 测试套件 | 70（68 通过 / 1 失败 / 1 跳过） |
| 用例 | 471（465 通过 / 2 失败 / 4 跳过） |
| 用时 | 49.052s |

**2 个失败（同一文件，负载下时序波动）：**

| 测试 | 失败摘要 |
|---|---|
| `tests/unit/providerEditScreen.test.tsx` › 新建页（routeId=new）可渲染但不产生 getSnapshot 循环 | 超过 5000ms 超时 |
| `tests/unit/providerEditScreen.test.tsx` › 新建页保存：创建 Provider 后跳转到编辑页 | 找不到 `accessibilityLabel="Base URL"`（异步渲染未就绪） |

**隔离重跑：**

```bash
npx jest tests/unit/providerEditScreen.test.tsx --runInBand
```

结果：`1 passed, 1 total; 7 passed, 7 total; 3.052s`。

结论：这 2 个失败与 iOS-TEST-01 I-02、iOS-REMEDIATION-01 记录的全量负载时序波动一致；**不能**据此说功能正确，也不能删除/放宽测试。它们是当前 B 类质量问题。

> 注意：根 `DEVELOPMENT-HANDOFF.md` 旧版记“467 通过 / 0 失败”；本次实测为 465/2/4。差异是运行波动，不是测试被修改。以本次实测与本文件为准，同时保留旧记录作为历史。

### 2.4 后端门禁说明

有两层门禁，数字不同，不要混淆：

| 门禁 | 输出 | 作用 |
|---|---|---|
| conftest 门禁 | `collected=27/27 critical=19/19 remediation=40/40`；`RESULT collected=67 executed=67 passed=67` | 安全专项 / 整改专项 / 关键用例计数 |
| pytest11 插件门禁 | `safety=27/27 remediation=40/40 total=998`；`RESULT collected=998 executed=998 passed=995 failed=3` | 全量收集/执行对账，拒绝子集和 `--noconftest` |

- 门禁强制全量；`-k` / `-m` / 单文件 / `--ignore` 会 exit 2，不是测试失败。
- `jme/p0_gate_dist/` 是 pytest11 分发包；新环境必须安装，否则 `required_plugins` 会让 pytest 拒绝启动。
- `--noconftest` 仍会让 conftest 级 AST/环境隔离/路径白名单失效；插件门禁只能保证“安全用例没被削减”。这是已登记的限制（RK-01 相关），不要宣称完全解决。

---

## 3. 测试目录与覆盖范围

### 3.1 后端（47 文件 / 998 用例）

| 主题 | 代表文件 |
|---|---|
| 启动安全 / 门禁 | `test_startup_safety.py`、`test_p0_*`、`test_p1_*` |
| 记忆 CRUD / 搜索 | `test_memories_crud.py`、`test_memories_query.py`、`test_search.py` |
| 抽取 / 候选 / 审批 | `test_extraction.py`、`test_extraction_api.py`、`test_security_gate.py`、`test_security_fix_b1.py` |
| 遗忘 | `test_forget_approval.py`（39 项） |
| 生命周期 | `test_lifecycle.py`、`test_lifecycle_governance.py`、`test_archive.py`、`test_audit_logs.py` |
| 已审批记忆保护 | `test_approved_memory_protection.py`（46 项） |
| 混合检索 / 向量 | `test_hybrid_search.py`、`test_hybrid_api.py`、`test_index_lifecycle.py`、`test_embedding.py`、`test_vector_store.py` |
| 导入导出 / 备份 | `test_export.py`、`test_initial_import.py`、`test_backup_restore.py` |
| 直写门禁 | `test_direct_write_gate.py` |
| P1 治理 | `test_p1_governance.py`、`test_p1_governance_api.py`、`test_p1_security_closure.py`、`test_p1_closure_v2.py` |
| JMR | `test_jmr_detectors.py`、`test_jmr_service.py`、`test_jmr_cost_policy.py`、`test_jmr_scheduler.py`、`test_jmr_privacy.py`、`test_jmr_security.py`、`test_jmr_provenance_f1.py` |

### 3.2 前端（70 文件 / 471 用例）

| 主题 | 代表文件 |
|---|---|
| 聊天 / 引擎 | `realChatEngine`、`chatEngineMemory`、`chatStore`、`chatPersistence`、`chatRealFlow`、`chatLogging`、`networkFailure` |
| 上下文 / Persona | `contextBuilder`、`personaPromptBuilder`、`personaChatEngine`、`persona*` |
| Provider / 模型 | `providerRepository`、`providerEditScreen`、`providerConnectionTester`、`providerModelFetcher`、`modelsDevSource`、`modelMetadataSync`、`modelPicker` |
| 预算 / 成本 | `budgetGuard`、`costMath`、`costScreen` |
| JME | `jmeClient`、`jmeFlow`、`jmeRuntime`、`jmeScreen`、`jmeSettingsSection`、`jmeMemoryReadStore`、`memoryScreen`、`memoryRetrievalService`、`memoryExtractionService`、`memoryContextBuilder` |
| DB / 迁移 | `database`、`themePreference`、`listStructure`、`nodeSqlDb` |
| 安全 | `apiKeyStore`、`redact`、`logger`、`check-secrets` |
| UI | `components`、`chatComponents`、`settingsScreen`、`rowOverflow` |

### 3.3 集成测试

- `tests/integration/jmeHttp.test.js`：需要 `JME_TEST_TOKEN` 才运行；否则 4 个 `itIfServer` 按设计 skip。**这不是违规 skip**。
- iOS-TEST-01 曾实测该文件：3 passed / 1 failed，失败是断言 `schema_version === 5`，真实服务器已是 v6（I-05）；本次未重跑。

---

## 4. 执行命令

```bash
# 后端全量（唯一允许的方式）
cd D:/JarvisAI/jme
./.venv/Scripts/python.exe -m pytest -q

# 带 JUnit XML
./.venv/Scripts/python.exe -m pytest -q --junitxml=../deliverables/evidence/backend.xml

# 统一入口（wrapper，拒绝 --noconftest）
./.venv/Scripts/python.exe scripts/run_tests.py

# 前端
cd D:/JarvisAI
npx tsc --noEmit
npx jest --runInBand

# 单文件调试（仅调试；正式回归必须全量）
npx jest tests/unit/providerEditScreen.test.tsx --runInBand
```

**不要**：

- `pytest tests/test_x.py`（门禁会 exit 2）
- `pytest -k xxx` / `-m xxx` / `--ignore`
- `pytest --noconftest`（conftest 防线失效）
- 删除/跳过失败测试
- 放宽断言

---

## 5. 当前测试的盲区

| 盲区 | 说明 |
|---|---|
| 当前 HEAD 真机 | 未在 iPhone 上重跑；iOS-TEST-02 是旧 HEAD |
| 物理断网 / 真机超时 | 只有模拟；未做真实断网 |
| 成本中心 | 页面是“未接入”，没有真实数据读取测试 |
| 备份/恢复 UI | 未实现，无测试 |
| 新环境 JME 初始化 | 无测试（因为路径不存在） |
| JMR HTTP / iOS | 无路由/页面，无法测 |
| JKG / JPA / 语音 / 工具 | 无实现 |
| 人员身份 / 003-C 接入 | 未接入审批，无法端到端测 |
| 生产数据库 | 未连接；所有测试用临时库 |
| 多进程并发 | 未做真实多进程压测 |
| 备份加密 | App 未实现 |
| CI | 无 |
| Lint | 无 ESLint |
| 覆盖率阈值 | 没有强制覆盖率门禁 |

---

## 6. 数据库迁移测试

### 6.1 后端

- `test_startup_safety.py`：27 条，断言 `MIGRATIONS[-1].version == 6`、四个入口抛 `MigrationBlocked`、拒绝路径零 DB 访问。
- `test_migration.py`：只读检视/版本/部分对象。
- `test_p0_remediation_r2.py`：迁移拒绝路径零 I/O。
- `test_backup_restore.py`：备份/恢复、完整性、缺失表、WAL 清理。
- `test_db.py`：外键、WAL、FTS5、表存在。
- **没有**“从空库建到 v6”的测试，因为该路径被安全策略阻断（A-01）。

### 6.2 前端

- `tests/db/database.test.js`：迁移、必需表、版本、失败路径。
- `tests/db/themePreference.test.js`：真实 SQLite 持久化 + 模拟重启。
- `tests/db/chatPersistence.test.js`：会话/消息持久化。
- `tests/db/listStructure.test.js`：JME 嵌套列表结构断言（不是性能）。
- 前端迁移没有从 v1 到 v6 的完整升级矩阵测试（`[待核实]` 覆盖程度）。

---

## 7. 历史测试基线（用于对比）

| 时间/任务 | 后端 | 前端 | 备注 |
|---|---|---|---|
| JW-00 前 | 951/948/3（报告口径） | 467/4/0 | 3 个 JMR 历史失败 |
| JW-01 | 913/910/3 | 467/4/0 | 新增 39 项 |
| JW-02 | 951/948/3 | 467/4/0 | 新增 38 项 |
| JW-03 | 997/994/3 | 467/4/0 | 新增 46 项 |
| JW-03-R1 | 998/995/3 | 467/4/0 | 整改 |
| 本次审计 | **998/995/3** | **465/2/4** | 本次实跑；前端波动 |

> 历史数字来自各报告；本次数字来自本次实跑。不要混用。

---

## 8. 质量结论

1. **后端不是全绿**：3 个 JMR 失败是真实功能问题，不是环境噪声；但不在当前用户主链路（JMR 未接入）。
2. **前端不是全绿**：2 个负载下时序失败；单文件通过，说明不是稳定逻辑错误，但仍是质量缺口。
3. **门禁有效**：全量 998 执行，27/40 安全用例在位数；子集/`--noconftest` 会被拒或削弱 conftest 防线。
4. **没有 CI**：所有结论依赖本地执行；新环境还要先安装 `p0_gate_dist`。
5. **真机证据过期**：最近一次 iOS 实测在 `2d05c68`，当前 HEAD 未重测。
6. **不能宣称“测试通过 = 功能验收通过”**。

---

*测试证据文件：`deliverables/evidence/docs-audit-backend.xml`（本次新增，未提交）、`docs-audit-backend.log` / `docs-audit-jest.log`（被 `.gitignore` 忽略）。*
