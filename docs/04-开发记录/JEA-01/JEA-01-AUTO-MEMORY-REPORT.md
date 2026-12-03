# JEA-01 非敏感记忆自动写入报告

- 任务：`JARVIS-CORE-FINISH-01` / JEA-01
- 日期：2026-11-18
- 执行模型：DeepSeek V4.1 Flash 1017
- Provider：`opencode-go`（模型 ID `deepseek-v4.1-flash`）
- 结论：**PASS**（真机自动写入、敏感保护、凭据拒绝、遗忘链路均通过）

---

## 1. 目标与边界

本次实现“用户明确表达记忆意图时，普通事实自动写入 JME；敏感信息继续保护；凭据永久拒绝”。

架构约束：

- JME 仍是唯一权威记忆底座；
- 不直接写 `memory_records`；
- 自动写入必须经过 `ApprovalService.review(approve)`；
- 不迁移数据库、不加表/字段、不启用 `JME_P1_GOVERNANCE_ENABLED`；
- 敏感分类不确定时 fail-closed。

## 2. 调用链

```text
用户消息
  → POST /api/v1/memories/auto-remember（X-API-Token）
  → AutoMemoryService.auto_remember
  → detect_memory_intent（显式记忆请求 / 强第一人称资料）
  → assert_writable + classify_candidate（凭据门禁）
  → personal_sensitivity.categories（健康/住址/财务/性/宗教/政治）
  → 去重与冲突检查（memory_records + memory_candidates）
  → 创建 MemoryCandidate（来源、消息 ID、规则版本、指纹、审计字段）
  → 敏感：PENDING_AUTHORIZATION，返回 PROTECTED
  → 冲突：PENDING，返回 CONFLICT
  → 普通：ApprovalService.review(approve)
  → 读取 memory_records.source_candidate_id 回执
  → 只有真实存在权威记忆行才返回 SAVED
```

接口：`POST /api/v1/memories/auto-remember`
请求：`text`、`conversation_id`、可选 `message_id/turn_id/source_id`
响应状态：`SAVED`、`PROTECTED`、`DUPLICATE`、`CONFLICT`、`DENIED`、`NO_INTENT`、`NO_MEMORY`、`FAILED`

## 3. 自然语言识别

`jme/app/services/auto_memory.py` 使用确定性规则，不依赖单一关键词：

- `记住……`、`帮我记住……`
- `保存到我的记忆……`
- `以后记得……`
- `以后按照这个习惯……`
- `更新我的个人信息……`
- `把这个加入长期记忆……`
- 无显式请求时，只接受强第一人称资料前缀（`我叫`、`我的职业`、`我长期使用`、`我喜欢`、`我习惯` 等）
- 否定式（`不要记住`、`别保存`）直接 `NO_INTENT`
- 普通聊天返回 `NO_INTENT`，不写候选

示例：

| 输入 | 结果 |
|---|---|
| 我叫梅凯龙，记住我的名字 | `SAVED` → `我叫梅凯龙` |
| 记住我喜欢喝美式咖啡 | `SAVED` → `我喜欢喝美式咖啡` |
| 我有糖尿病，记住这个健康信息 | `PROTECTED` (`health`)，不写权威记忆 |
| 记住我的手机号是 13800138000 | `PROTECTED` (`phone_cn`)，候选内容已脱敏 |
| 记住我的 api_key=sk-… | `DENIED` (`credential_blocked`)，不产生候选 |
| 今天天气不错 | `NO_INTENT` |

## 4. 敏感性策略

新增 `jme/app/core/personal_sensitivity.py`，只返回分类名，不返回命中值：

- `health`：健康、疾病、诊断、医院、药物、手术、抑郁、焦虑等
- `home_address`：家庭住址、详细地址、门牌、户籍、身份证等
- `finance`：银行账户、工资、收入、存款、负债、贷款、信用卡等
- `sexual`：性取向、性生活、出柜等
- `religion`：宗教信仰、信教、佛教、基督教等
- `politics`：政治倾向、政治立场、党派、投票、选举等

命中任一分类即 `PROTECTED`，候选状态 `PENDING_AUTHORIZATION`，不自动写入。凭据由既有 `security_gate` 独立拦截，优先于敏感性策略。

## 5. 写入与回执真实性

- `SAVED` 仅在 `ApprovalService.review` 成功且能按 `source_candidate_id` 查到真实 `memory_records` 行时返回；
- `ApprovalService` 内部再次执行凭据/PII 门禁，并在同一事务中写权威记忆、审批事件与审计；
- 审批失败返回 `FAILED`，不回退为“已保存”；
- 前端 `chatStore` 只在真实回执状态为 `SAVED/PROTECTED/DENIED/DUPLICATE/CONFLICT/FAILED` 时展示 Banner；
- 网络失败显示“自动记忆请求失败，未确认写入长期记忆”，不伪造成功。

## 6. 前端接入

- `src/services/jme/jmeClient.ts`：新增 `autoRemember`，严格映射服务端状态；
- `src/stores/chatStore.ts`：聊天成功后调用 `/auto-remember`；每条消息交给后端判定，避免客户端关键词漏判；
- `src/features/chat/ChatScreen.tsx`：展示保存/保护/拒绝/重复/冲突/失败 Banner；
- `app/(tabs)/memory.tsx`：总览卡片（生效、自动写入、敏感待授权、JMR 待审核）、搜索、类型筛选、修改、两步遗忘、JMR 工作区；
- `src/components/memory/JmeMemoryEditModal.tsx`：修改经 JW-03 修改申请 + 审批执行，不直接改库。

## 7. 测试

后端 `jme/tests/test_auto_memory.py`（17 个用例）：

```text
PASS test_intent_parser_handles_explicit_requests
PASS test_name_is_auto_saved_through_approval_service
PASS test_occupation_device_and_preference_auto_save
PASS test_health_information_is_held_not_written
PASS test_all_sensitive_categories_are_held[5 类敏感信息]
PASS test_phone_pii_is_held_and_redacted
PASS test_credential_is_denied_and_not_persisted
PASS test_duplicate_does_not_write_twice
PASS test_conflict_is_held_for_review
PASS test_write_failure_is_not_reported_as_saved
PASS test_no_intent_is_not_written
PASS test_auto_written_memory_can_be_forgotten
PASS test_http_auto_remember_receipt
```

前端：

- `tests/unit/jmeClient.test.ts`：回执映射；
- `tests/unit/chatStoreMemoryExtraction.test.ts`：明确记忆请求触发 `autoRemember` 并写入回执；
- `tests/unit/memoryScreen.test.tsx`：总览、自动写入标签、搜索、修改、两步遗忘、JMR 子页、错误态；
- `tests/unit/memoryRetrievalService.test.ts`：身份问题扩展检索。

全量结果：后端 `1040 passed`；前端 `517 passed / 4 skipped`；`tsc --noEmit` 0 错误。

## 8. 真机验收

设备：iPhone 14 Pro / iOS 27.0.1 / Expo Go 58.0.8。

| 项目 | 结果 | 证据 |
|---|---|---|
| 「记住我喜欢喝美式咖啡」自动写入 | PASS | 聊天回执“已保存到长期记忆”；记忆 Tab 显示并带“自动写入” |
| 真实库权威记忆 | PASS | `我喜欢喝美式咖啡`、`我叫梅凯龙`，`metadata.engine="auto-memory"` |
| 候选审批结果 | PASS | 两条候选 `APPROVED`，`server_security_result=ALLOWED` |
| 敏感健康信息 | PASS | 后端测试：`PROTECTED`，权威记忆 0 行 |
| 凭据 | PASS | 后端测试：`DENIED`，候选 0 行 |
| 重复写入 | PASS | 再次请求返回 `DUPLICATE`，不新增记忆 |
| 遗忘后不可检索 | PASS | 两步遗忘测试：状态 `DELETED` |

## 9. 已知限制（B 类）

1. 敏感性策略是关键词防线，不是完整性承诺；未命中关键词不等于自动安全，凭据/PII 正则门禁仍独立执行。
2. 一条消息只提取一个事实片段；复合长句可能只保存主要片段。
3. 敏感候选会保存脱敏后的候选内容等待授权，App 当前没有“敏感授权”入口；这是 fail-closed 的产品缺口，不是自动写入。
4. 自动写入只在聊天成功完成后触发；聊天失败不会写记忆。
5. 语义等价但措辞不同的记忆可能共存（例如导入的“用户姓名为梅凯龙”与自动写入的“我叫梅凯龙”）；当前去重只处理高相似文本，不做实体级合并，避免误删。
6. `MANUALLY_APPROVED` 是既有审批结果标签，自动路径由服务端代调审批，不代表用户逐条点击。

## 10. 变更文件

新增：

- `jme/app/core/personal_sensitivity.py`
- `jme/app/services/auto_memory.py`
- `jme/tests/test_auto_memory.py`
- `src/components/memory/JmeMemoryEditModal.tsx`
- `deliverables/evidence/jarvis-core-finish-01/device-acceptance.md`

修改：

- `jme/app/api/routes/extraction.py`
- `jme/app/schemas/extraction.py`
- `jme/app/container.py`
- `src/types/jme.ts`
- `src/services/jme/jmeClient.ts`
- `src/services/jme/memoryRetrievalService.ts`
- `src/services/ai/personaPromptBuilder.ts`
- `src/stores/chatStore.ts`
- `src/stores/jmeManagementStore.ts`
- `src/features/chat/ChatScreen.tsx`
- `app/(tabs)/memory.tsx`
- `app/jme.tsx`
- `tests/unit/jmeClient.test.ts`
- `tests/unit/chatStoreMemoryExtraction.test.ts`
- `tests/unit/memoryRetrievalService.test.ts`
- `tests/unit/memoryScreen.test.tsx`

未修改数据库 schema、迁移文件、生产治理开关。
