# JME-MEMORY-OVERVIEW-01 测试报告

> 任务：**后端 1168 passed / 0 failed；前端 576 passed / 4 skipped；TypeScript 0 errors**
> 真机：**未执行**（当前环境无可用 iPhone 14 Pro）

---

## 1. 测试结果总览

| 项目 | 结果 |
|---|---|
| 后端 pytest | **1168 passed / 0 failed / 0 skipped** |
| 前端 Jest | **623 passed / 4 skipped / 627 total**（81 套通过 + 1 套跳过） |
| TypeScript `tsc --noEmit` | **0 errors** |
| iOS Metro bundle | **成功** |
| 数据库 Schema | **v6 未变** |
| 只读验证 | **8 张表逐行一致**（调用接口前后零差异） |

基线对比：

| 项目 | 基线（JARVIS-NEXT-01 结束） | 本次 | 增量 |
|---|---:|---:|---:|
| 后端 pytest | 1085 | 1168 | **+83** |
| 前端 Jest | 548 | 623 | **+75** |
| Jest suites | 78 | 82 | **+4** |

**没有删除、跳过或降低任何既有断言。**

---

## 2. 新增后端测试（83 例）

文件：`jme/tests/test_memory_overview.py`（40 例）、`jme/tests/test_memory_overview_cache.py`（10 例）、`jme/tests/test_memory_overview_enricher.py`（26 例）、`jme/tests/test_llm_provider_content.py`（7 例）

| 覆盖项 | 用例 |
|---|---|
| 正常读取真实 JME 记忆 | `test_reads_real_active_memories` |
| 每条摘要可追溯 | `test_every_item_is_traceable_to_a_live_active_memory` |
| 多类别汇总 | `test_multi_category_mapping`、`test_category_membership_is_deterministic` |
| 空记忆状态 | `test_empty_database_yields_no_fabricated_content` |
| 已删除记忆 | `test_deleted_memory_is_excluded` |
| 已合并记忆 | `test_merged_memory_is_excluded` |
| 过期记忆 | `test_expired_memory_is_excluded` |
| 空内容 | `test_blank_content_is_excluded` |
| 凭据过滤（5 种形态） | `test_credential_shaped_content_never_reaches_the_overview`（参数化） |
| 凭据藏在 metadata | `test_credential_inside_metadata_is_excluded` |
| 敏感记忆保护（7 类） | `test_personal_sensitive_content_is_excluded`（参数化） |
| 排除原因不含原文 | `test_sensitivity_reasons_are_value_free` |
| 不过度过滤 | `test_ordinary_content_is_not_over_filtered` |
| 冲突保留不确定性 | `test_different_names_are_flagged_without_choosing` |
| 单一姓名不算冲突 | `test_single_name_is_not_a_conflict` |
| 共享词不误报冲突 | `test_unrelated_shared_words_do_not_create_a_conflict` |
| 项目状态冲突 | `test_project_status_disagreement_is_reported` |
| 新增记忆后刷新 | `test_new_memory_appears_on_refresh` |
| 更新记忆后刷新 | `test_updated_memory_changes_the_source_version` |
| 遗忘后清理 | `test_forgotten_memory_disappears` |
| AI 总结失败降级 | `test_failing_enricher_falls_back_to_deterministic_output` |
| 降级成功标记 | `test_successful_enricher_marks_the_payload` |
| enrich 默认关闭 | `test_enrich_flag_is_off_by_default_on_the_api` |
| enrich 参数被接受 | `test_enrich_query_is_accepted` |
| 服务端整理：合法输出被采纳 | `test_valid_reply_is_adopted` |
| 服务端整理：部分采纳 | `test_partial_adoption_keeps_rejected_categories` |
| 服务端整理：全部拒绝不标记 | `test_all_rejected_means_no_enhancement` |
| 服务端整理：失败降级（4 种） | `test_failures_return_the_deterministic_payload` |
| 服务端整理：Token 不外泄 | `test_live_token_never_reaches_the_provider` |
| 服务端整理：空数据不调模型 | `test_empty_payload_does_not_call_the_model` |
| 服务端整理：无模型不启用 | `test_no_provider_means_no_enricher` |
| 缓存：无模型只有确定性摘要 | `test_no_enricher_means_deterministic_only` |
| 缓存：整理后写入缓存 | `test_enrich_populates_the_cache` |
| 缓存：命中时零模型调用 | `test_cached_summaries_are_reused_without_a_model_call` |
| 缓存：新增记忆标记过期 | `test_new_memory_marks_the_cache_stale` |
| 缓存：变更后 refresh 重算 | `test_refresh_regenerates_after_a_change` |
| 缓存：refresh 即使未变也重算 | `test_refresh_forces_a_call_even_when_current` |
| 缓存：失败不污染缓存 | `test_failing_enricher_does_not_poison_the_cache` |
| 缓存：遗忘记忆使缓存过期 | `test_forgotten_memory_invalidates_the_cache` |
| 缓存：条目不可变 | `test_cache_entry_is_immutable` |
| 缓存：clear 清空 | `test_cache_clear_forgets_everything` |
| 服务端整理：数字校验 | `test_novel_numbers_are_detected` |
| 服务端整理：解析容错 | `test_parse_tolerates_fences_and_prose` |
| 服务端整理：拒绝无效结构 | `test_parse_rejects_unusable_shapes` |
| 服务端整理：校验规则（5 种） | `test_validate_rejects_untrustworthy_rows` |
| 服务端整理：提示词含 ID | `test_prompt_carries_ids_and_excerpts` |
| LLM 正文解析 | `test_plain_string_content`、`test_content_parts_are_joined` |
| 空内容原因诊断 | `test_truncated_reply_names_the_token_limit` 等 4 例 |
| 错误不泄露正文 | `test_error_messages_never_echo_the_reply_body` |
| API 需要 Token | `test_api_requires_token` |
| API 返回汇总 | `test_api_returns_the_overview` |
| API 只读 | `test_api_is_read_only` |
| API 拒绝写方法 | `test_api_rejects_write_methods` |

---

## 3. 新增前端测试（75 例）

### 3.1 `tests/unit/memoryOverviewPanel.test.tsx`（21 例）

| 覆盖项 | 用例 |
|---|---|
| 汇总模块正确显示 | `shows the title, update time and category summaries` |
| 展开 / 收起 | `collapses to three categories and expands on demand` |
| 原始记忆跳转 | `opens the original memory when a summary is pressed` |
| 空状态 | `shows an empty state without inventing content` |
| 加载状态 | `shows a loading hint while the first load runs` |
| 网络异常 | `surfaces a network error and offers retry` |
| 刷新失败保留旧结果 | `keeps the last good result visible when a refresh fails` |
| 刷新按钮 | `triggers a refresh from the header button` |
| 冲突不取舍 | `marks a category as uncertain without picking a value` |
| 排除说明无原文 | `explains what was excluded without echoing the content` |
| JME 未启用 | `does not render summaries when JME is disabled` |
| 模型整理按钮可点 | `offers model organization and reports the outcome` |
| 整理结果说明 | `shows the organize note and the AI marker` |
| 优先显示 AI 摘要 | `prefers the AI summary over the raw excerpt when present` |
| 整理中禁用 | `disables the organize button while organizing` |
| 无可用记忆时隐藏 | `hides the organize button when nothing is eligible` |
| 过期标记 | `marks a stale overview so the user knows it needs regenerating` |
| 模型名显示 | `names the model that produced a current summary` |
| 时间格式化 | `formatUpdatedAt` 3 例 |

### 3.2 `tests/unit/memoryScreen.test.tsx`（新增 4 例，共 15 例）

| 覆盖项 | 用例 |
|---|---|
| 汇总模块在页面中显示 | `loads the memory overview on mount and shows real excerpts` |
| 原始记忆跳转 | `opens the original memory from an overview excerpt` |
| 空状态 | `shows the overview empty state when nothing is eligible` |
| 只在「记忆」视图显示 | `hides the overview panel inside the 整理 tab` |

### 3.3 `tests/unit/jmeClient.test.ts`（新增 3 例，共 12 例）

| 覆盖项 | 用例 |
|---|---|
| 汇总响应映射 | `记忆汇总映射为可追溯分类与记忆 ID` |
| 缺字段不编造 | `记忆汇总缺字段时不编造内容` |
| 网络失败脱敏 | `记忆汇总网络失败抛出脱敏错误` |

### 3.4 `tests/unit/memoryOrganizer.test.ts`（31 例）

| 覆盖项 | 用例 |
|---|---|
| 数字提取与判定 | `extracts multi-digit numbers only`、`flags numbers the sources never contained` |
| JSON 解析（纯/代码块/容错） | `parses plain JSON`、`parses fenced JSON`、`repairs trailing commas` |
| 解析失败诊断 | `explains an empty response`、`names truncation as the likely cause`、`reports the top-level keys it actually got` |
| 替代字段名 | `accepts alternative field names` |
| 假 ID 拒绝 | `rejects a summary citing an unknown id` |
| 超长拒绝 | `rejects an overlong summary` |
| 可追溯通过 | `accepts a traceable summary` |
| 拒绝原因文案 | `explains why a row was rejected` |
| 提示词含 ID | `puts memory ids and excerpts into the prompt` |
| 采纳合法摘要 | `adopts a valid model summary` |
| 编造事实拒绝 | `keeps the deterministic summary when the model invents a fact` |
| 编造 ID 拒绝 | `keeps the deterministic summary when the model cites a fake id` |
| 无密钥降级 | `falls back when no API key is stored` |
| 无模型降级 | `falls back when no model is configured` |
| 无价格降级 | `falls back when the model has no price` |
| 预算不足降级 | `falls back when the budget refuses the reservation` |
| 请求失败降级 | `falls back when the provider call fails` |
| 空正文诊断 | `reports the adapter reason for an empty reply` |
| 推理模型不下发上限 | `never sends a token cap to a reasoning model` |
| 推理模型不重试 | `does not retry a reasoning model at all` |
| 普通模型截断后无上限重试 | `retries a truncated ordinary model without a cap` |
| 重试仍空则降级 | `keeps the deterministic summary when the retry is still empty` |
| 非截断不重试 | `does not retry when the reply was simply empty without truncation` |
| 空记忆不调模型 | `does not call the model when there is nothing to organize` |
| 不改动原始条目 | `never mutates the memory ids or excerpts` |

### 3.5 `tests/unit/localOverviewCache.test.ts`（22 例）

| 覆盖项 | 用例 |
|---|---|
| 损坏数据回退 | `returns empty state for absent or corrupt values` |
| 空摘要丢弃 | `drops a summary with no usable text` |
| 非字符串值丢弃 | `drops non-string summary entries` |
| 序列化往返 | `round-trips a valid state` |
| 合并摘要 | `attaches cached summaries and marks the overview enhanced` |
| 无缓存不改动 | `leaves the overview untouched when there is no cache` |
| 不虚构分类 | `never invents a summary for a category missing from the cache` |
| 版本匹配 | `matches only the same source version` |
| 周期判断（4 例） | 首次即到期、未到、已到、周期为 0 永不自动 |
| 持久化 | `persists and reloads state` |
| 清空 | `clears the cache` |
| 存储失败容错 | `survives a failing storage backend` |

### 3.6 深色 / 浅色主题

组件全部通过 `useColorTheme()` 取色，没有硬编码颜色值：

- 背景 `theme.colors.bgElevated`
- 主文本 `theme.colors.text`
- 次要文本 `theme.colors.textSecondary`
- 提示 `theme.colors.textTertiary`
- 强调 `theme.colors.accent`
- 警告 / 危险 `theme.colors.warning` / `theme.colors.danger`

既有 `theme.test.ts`、`themePersistence.test.ts` 通过；主题切换不需要组件内分支。

---

## 4. 只读性与数据完整性验证

### 4.1 单元级

- `test_api_is_read_only`：连续调用两次接口，逐行比对 `memory_records`，完全一致。
- `test_api_rejects_write_methods`：POST/PUT/PATCH/DELETE 均 >= 400。

### 4.2 库级

脚本：`deliverables/analysis/tools/_overview_readonly.py`

对 8 张表做全表快照比对：

| 表 | 行数 | 调用接口前后 |
|---|---:|---|
| `memory_records` | 183 | **一致** |
| `memory_candidates` | 24 | **一致** |
| `memory_corrections` | 69 | **一致** |
| `memory_summaries` | 1 | **一致** |
| `memory_merges` | 3 | **一致** |
| `memory_audit_logs` | 467 | **一致** |
| `memory_sources` | 2 | **一致** |
| `memory_forget_requests` | 2 | **一致** |

Schema 最大版本 **6**，表 33 个、索引 38 个，未新增。

### 4.3 真实接口验证

脚本：`deliverables/analysis/tools/_overview_api_check.py`

| 检查 | 结果 |
|---|---|
| 无 Token | **401** |
| 带 Token | **200** |
| eligible / excluded | 164 / 7（全部为 `personal_sensitive`） |
| 渲染的记忆 ID 数 | 75 条引用、57 个唯一 ID |
| 其中缺失或非 ACTIVE | **0** |
| 禁用词扫描（`sk-`、`ghp_`、私钥头、手机号、银行卡、高血压） | **0 命中** |
| 调用后 `memory_records` 指纹 | **未变** |

### 4.4 AI 整理的服务端验证

脚本：`deliverables/analysis/tools/_overview_e2e_check.py`

| 检查 | 结果 |
|---|---|
| `GET /overview`（默认） | 200，`ai_enhanced=false` |
| `GET /overview?enrich=true` | 200，未配置模型时 `ai_enhanced=false` 且无 `ai_model` |
| enrich 是否改变数据面 | `eligible_count` / `excluded_count` / `source_version` **完全一致** |
| 7 个分类的引用 ID | 全部为 32 位真实 ID，无占位符 |
| 凭据标记扫描（password / api_key / private key / token=） | **0 命中** |
| 无 Token 访问 enrich | **401** |

### 4.5 缓存契约验证

脚本：`deliverables/analysis/tools/_overview_cache_e2e.py`

| 请求 | `ai_state` | 说明 |
|---|---|---|
| `GET /overview` | `none` | 未配置模型，确定性摘要 |
| `GET /overview?enrich=true` | `none` | 无模型可调用，静默降级 |
| `GET /overview`（二次） | `none` | 未产生缓存，行为一致 |
| `GET /overview?refresh=true` | `none` | 强制路径同样降级 |
| `GET /overview?refresh=true` 无 Token | — | **401** |

`source_version` 在四次请求中稳定为 `f0d35f4d0d89…`，证明：
数据面没有被 enrich/refresh 改变，缓存键可复现。

**缓存行为本身**由 10 例单元测试覆盖（`test_memory_overview_cache.py`），
使用假的 enricher 验证 current / stale / 强制刷新三条路径。

结论：`enrich` 只影响显示文本，不改变底层记忆集合，也不会在未授权时放行。

---

## 5. 敏感信息保护验证

### 5.1 继承的既有规则

| 规则来源 | 作用 |
|---|---|
| `core/sensitive.py` `CREDENTIAL_CATEGORIES` | 私钥、JWT、OpenAI/GitHub/AWS/Slack Token、Bearer、密码赋值、连接串、验证码、中文密码、通用 token、API token、unsafe metadata |
| `core/sensitive.py` `PII_CATEGORIES` | 身份证、银行卡、手机号、邮箱 |
| `core/personal_sensitivity.py` | 健康、精确住址、财务、性、宗教、政治 |
| `auto_governance` 写入门禁 | 凭据绝不入库 |

### 5.2 汇总服务的处理

`memory_overview.sensitivity_reasons()`：

- 命中 **凭据类** → 排除，原因记为 `credential`
- 命中 **PII** → 排除，原因记为 `pii`
- 命中 **个人敏感类别** → 排除，原因记为 `personal_sensitive`
- `metadata_json` 递归扫描到 6 层，任一字符串命中凭据 → 排除
- 只返回类别名，**从不返回命中的原文**

### 5.3 真实库上的效果

当前 171 条 ACTIVE 记忆中，7 条被排除，全部为 `personal_sensitive`：

- 健康类（血糖、心率、GLP-1、检查指标）
- 财务类（逾期、还款记录）
- 明确的住址/籍贯隐私要求

这与既有策略一致，说明汇总没有绕开任何授权。

### 5.4 fail-closed

- 分类不确定时的表现：宁可整条排除，不做部分展示。
- 凭据绝不进入汇总：即使原记忆存在（历史遗留），读取时也会被过滤。
- 未新增任何授权旁路；未扩大敏感信息访问权限。

---

## 6. iOS bundle 验证

```
npx expo export --platform ios
iOS Bundled 10871ms node_modules/expo-router/entry.js (1327 modules)
Exported: ...jarvis-next-01-export
```

本次新增组件与 store 均被正确打包，无解析错误。

---

## 7. 真机验证

**未执行。** 当前 Windows 环境无可用 iPhone 14 Pro，无法完成真机验收。

逐项清单见 `JME-MEMORY-OVERVIEW-01-DEVICE-ACCEPTANCE.md`，全部标记 **NOT TESTED**。

---

## 8. 已知限制

| 编号 | 限制 | 影响 |
|---|---|---|
| OV-1 | 「近期重点」= 30 天内 + importance ≥ 6.5 | 批量导入后仍可能偏多；界面已注明依据 |
| OV-2 | 分类关键词为固定词表 | 新领域主题可能落入「近期重点」而非专属分类 |
| OV-3 | 冲突识别只覆盖「姓名不一致」和「同主题项目状态不一致」 | 其他形式的矛盾不会被标记，但也不会被错误地合并 |
| OV-4 | 汇总每次请求实时计算，未做服务端缓存 | 实测 183 条记忆 29-46ms（首次 335ms 含连接建立），规模增大后需要缓存 |
| OV-5 | 本地整理需在 App 设置中开启「用本地模型整理记忆汇总」，并使用已配置的默认模型 | 未开启时按钮会提示；开启后按周期自动整理 |
| OV-6 | 真机未验证 | 需在有设备的环境完成 |
| OV-7 | 本地整理为一次模型请求，受 App 的 Provider 超时约束 | 慢模型会让按钮转圈较久；加载态独立，不阻塞列表 |
| OV-8 | 模型输出只做规则校验，不做语义事实核验 | 无法识别「措辞上没编数字、但语义上存在偏差」的情况 |
| OV-9 | 推理模型不下发 `max_tokens`，由供应商使用自身默认上限 | 供应商默认上限过低时仍可能截断；此时建议改用非推理模型 |
