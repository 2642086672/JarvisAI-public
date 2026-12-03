# JME-AUTO-GOVERNANCE-01 测试报告

- 日期：2026-11-18
- 分支：`main`，HEAD `71311ede10b160865ffcd42d3e5117a524fde452`
- 执行模型：DeepSeek V4.1 Flash 1017（Provider `opencode-chat`）

---

## 1. 汇总

| 测试 | 命令 | 数量 | 结果 |
|---|---|---|---|
| 后端全量 | `.venv\Scripts\python.exe -m pytest -q` | 1083 | **PASS**（1083 passed / 0 failed / 0 skipped） |
| P0-03A 安全门禁 | 内置于 pytest | 27 safety + 40 remediation | **PASS**（27/27、40/40） |
| 前端全量 | `npx jest --runInBand` | 525（4 skipped） | **PASS**（521 passed / 4 既有跳过） |
| TypeScript | `npx tsc --noEmit` | — | **PASS**（0 错误） |
| 真机 | iPhone 14 Pro / iOS 27.0.1 / Expo Go 58.0.8 | 7 项 | **PASS**（见 DEVICE-ACCEPTANCE） |

后端日志与 JUnit：`deliverables/evidence/jme-auto-governance-01/backend-pytest-final.log` / `.xml`
前端日志：`deliverables/evidence/jme-auto-governance-01/frontend-jest-final.log`
TypeScript：`deliverables/evidence/jme-auto-governance-01/typescript-final.log`

说明：4 个 skip 为既有跳过项，本任务未新增跳过、未删除或降低断言。

---

## 2. 新增后端测试（`jme/tests/test_auto_governance.py`）

### 2.1 识别与策略

- `test_intent_accepts_profile_facts_without_keyword`
- `test_question_hypothetical_and_third_party_are_not_facts`（含 `我喜欢喝什么咖啡`、`我的爱好是什么`）
- `test_relation_classification_is_conservative`
- `test_word_containing_change_character_is_not_an_update`（“改善岗”回归）
- `test_mergeable_group_rejects_merely_similar_memories`

### 2.2 自动新增

- `test_plain_name_is_auto_saved_without_keyword`
- `test_plain_preference_is_auto_saved`
- `test_explicit_request_still_saves`
- `test_write_failure_is_not_reported_as_saved`

### 2.3 自动去重

- `test_identical_sentence_is_not_written_twice`
- `test_different_wording_of_same_fact_is_deduplicated`
- `test_same_preference_across_conversations_stays_single`

### 2.4 自动更新

- `test_explicit_preference_change_updates_in_place`
- `test_update_keeps_old_value_in_audit_history`
- `test_project_status_update_retires_old_state`
- `test_update_does_not_overwrite_unrelated_memory`（真机缺陷回归）
- `test_update_failure_keeps_old_value`

### 2.5 自动合并

- `test_auto_merge_collapses_equivalent_memories`
- `test_auto_merge_dry_run_writes_nothing`
- `test_auto_merge_skips_memories_that_differ_in_detail`

### 2.6 过期治理

- `test_expiry_only_archives_explicitly_expired_memories`
- `test_expiry_never_touches_memories_without_expiry`
- `test_expiry_dry_run_writes_nothing`

### 2.7 冲突处理

- `test_ambiguous_change_is_held_not_overwritten`
- `test_ambiguous_multi_target_is_held_not_written`
- `test_explicit_correction_updates_instead_of_conflicting`
- `test_conflict_does_not_overwrite_high_confidence_memory`

### 2.8 敏感与凭据

- `test_health_information_is_held`
- `test_all_sensitive_categories_are_held`（健康/住址/财务/性/宗教/政治 5 参数）
- `test_residence_statement_is_held`（`我住在杭州` fail-closed）
- `test_phone_pii_is_held_and_redacted`
- `test_credential_is_denied_and_not_persisted`
- `test_sensitive_fact_never_reaches_update_path`

### 2.9 治理摘要与 HTTP

- `test_governance_summary_reports_real_counts`
- `test_http_auto_remember_returns_updated_status`
- `test_http_governance_endpoints_are_real`
- `test_governance_endpoints_require_token`

---

## 3. 既有测试调整（未降低强度）

| 文件 | 调整 | 原因 |
|---|---|---|
| `tests/test_auto_memory.py` | 冲突用例改为同属性（职业）差异 | 旧用例用“Nebula 缓存”两段不同事实，新策略正确判定为 INDEPENDENT，不再制造冲突 |
| `tests/test_hybrid_search.py` | 新增长问句检索用例 | 覆盖 `我喜欢喝什么咖啡` → `…手冲咖啡` 的 OR 回退 |

---

## 4. 前端新增/调整测试

- `tests/unit/memoryRetrievalService.test.ts`
  - 问句去噪二次检索；
  - 关键词记忆加权后进入上下文；
  - 候选池扩大但最终上下文仍受 maxResults 限制；
  - 身份问题扩展检索（既有，调用次数更新为 3）。
- `tests/unit/memoryScreen.test.tsx`
  - 两栏结构（记忆/待处理）；
  - 自动更新统计；
  - 待处理中的治理动作先预览；
  - 普通记忆无逐条批准按钮；
  - 冲突候选渲染与处理入口。

---

## 5. 真实数据库验证（只读）

证据文件：`deliverables/evidence/jme-auto-governance-01/real-db-evidence.txt`

- schema v6，33 张表（无新增）；
- ACTIVE 171 / MERGED 7 / DELETED 5；
- `AUTO_UPDATE` 审计 3 条，均带 before/after；
- `AUTO_MERGE_CONFIRM` 3 组，`AUTO_MERGE_SOURCE` 7 条；
- `memory_merges` 3 条 CONFIRMED；
- 62 条待审核 correction 未变（任务前后都是 62）。

---

## 6. JMR 62 条提案分析（只读，未处理）

脚本与输出：`jmr_governance_analysis.py`、`jmr-pending-analysis.txt`

| 指标 | 值 |
|---|---|
| 待审核提案 | 62 |
| 规则分布 | CONFLICT/WORDING_DIFF 61；STATUS_CHANGE 1 |
| 自身已过期 | 0 |
| 关系判定 CONFLICT（仍需人工） | 31 |
| 关系判定 DUPLICATE（可安全归类） | 4 |
| 关系判定 UPDATE（可安全归类） | 2 |
| 关系判定 INDEPENDENT（已不再可比） | 25 |
| 涉及不同来源记忆 | 70 |

结论与治理方案：

1. 62 条全部来自 `2026-11-17T08:25` 的同一次反思运行，不是重复数据；
2. 约一半（31 条）是真实单值属性冲突，必须人工判断；
3. 4 条为等价表述、2 条为明确更新，可在未来征得授权后由 JME 自动归类；
4. 25 条两条来源已不再描述同一属性，可标记为“已失效”而非用户决策；
5. **本任务未修改任何提案状态**（pending 前后均为 62）。

---

## 7. 与验收标准的对应

| 标准 | 结果 |
|---|---|
| 普通记忆自动新增 | PASS |
| 自动去重 | PASS |
| 明确新信息自动更新 | PASS |
| 安全范围内自动合并 | PASS（真实库 3 组，设备复测合并成功） |
| 不确定冲突保守处理 | PASS |
| 敏感信息保护 | PASS |
| 凭据拒绝持久化 | PASS |
| 所有变更经 JME 正式服务 | PASS |
| JMR 无越权 | PASS |
| 用户可查看/修改/遗忘 | PASS |
| 普通记忆不再逐条审批 | PASS |
| 数据库 v6 未突破 | PASS |
| 全量回归 | PASS |
| iPhone 核心流程 | PASS |
| 无未隔离 A 类 | PASS |
