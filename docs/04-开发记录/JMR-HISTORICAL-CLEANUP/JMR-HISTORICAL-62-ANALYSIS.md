# JMR 历史 62 条待审核提案只读复核分析

> 任务：JARVIS-NEXT-01-C
> 执行日期：2026-11-18
> 数据库：`jme/data/jme.db`，Schema v6（`schema_migrations` 最大版本 = 6，未做任何迁移）
> 性质：**只读分析**。本轮未批准、未拒绝、未忽略、未修改任何提案或权威记忆。
> 明细：`JMR-HISTORICAL-62-DETAILS.csv`（62 行，62 个唯一提案 ID）
> 决策建议：`JMR-HISTORICAL-62-DECISION-PLAN.md`

---

## 1. 复核结论摘要

| 结论 | 数量 |
|---|---:|
| 实际读取到的 PENDING 提案 | **62** |
| 真实冲突（需要负责人判断） | **1** |
| 重复表达（同一事实的不同粒度/措辞） | **21** |
| 明确更新（存在明确时间变化或用户纠正） | **0** |
| 不再可比或可能失效 | **40** |
| 来源状态已变化（MERGED，审核必然 VOID） | **9** |
| 需要用户判断 | **1** |
| 需要进一步核查 | **10** |

**最重要的发现：历史报告中“31 条真实冲突”的结论没有被当前数据复核复现。**
按当前来源原文重新判断，62 条中只有 1 条（`jmr-CONFLICT-7605dbde9359b9ed`）构成真正需要用户裁决的偏好张力；其余 61 条要么是重复/补充信息，要么是不同主题被误配对，或者是来源已合并的失效提案。

这不是“把冲突改小”，而是数据本身显示：这批提案来自一次批量设备测试运行，检测器把“句式相似”当成了“同一事实”，把大量并不矛盾的记忆配成了 CONFLICT/WORDING_DIFF。

---

## 2. 只读保证

### 2.1 读取方式

- 使用 SQLite URI `file:.../jme.db?mode=ro` 打开数据库；连接层禁止写入。
- 只执行 `SELECT` / `PRAGMA` 读取语句。
- 未调用任何 JME/JMR 写接口，未调用 `POST /proposals/{id}/review`、`reject`、`approve`、`void` 或任何治理接口。
- 未执行 `INSERT` / `UPDATE` / `DELETE` / `DROP` / `ALTER` / `VACUUM`。
- 未运行任何会触发业务写路径的脚本。
- 分析脚本：`jme/scripts/_next01_extract_62.py`、`jme/scripts/_next01_build_reports.py`、`jme/scripts/_next01_validate_csv.py`。

### 2.2 分析前后数据快照

| 指标 | 分析前 | 分析后 | 变化 |
|---|---:|---:|---|
| Schema 最大版本 | 6 | 6 | 无 |
| `memory_records` ACTIVE | 171 | 171 | 无 |
| `memory_records` DELETED | 5 | 5 | 无 |
| `memory_records` MERGED | 7 | 7 | 无 |
| `memory_corrections` PENDING | 62 | 62 | 无 |
| `memory_corrections` REJECTED | 1 | 1 | 无 |
| `memory_corrections` RESOLVED | 5 | 5 | 无 |
| `memory_corrections` VOID | 1 | 1 | 无 |
| `memory_candidates` APPROVED | 12 | 12 | 无 |
| `memory_candidates` PENDING_AUTHORIZATION | 2 | 2 | 无 |
| `memory_candidates` REJECTED | 10 | 10 | 无 |
| `memory_summaries` PENDING | 1 | 1 | 无 |
| `memory_merges` CONFIRMED | 3 | 3 | 无 |

> 分析后数字由任务收尾时重新读取并核对（见 `JARVIS-NEXT-01-REPORT.md` 与 `JARVIS-NEXT-01-TEST-REPORT.md`）。若期间有其他任务写入，会在总报告中单独说明，不会归因于本分析。

---

## 3. 数据来源与读取范围

### 3.1 提案来源

62 条 PENDING 提案全部位于 `memory_corrections` 表：

- `rule = CONFLICT`：61 条
- `rule = STATUS_CHANGE`：1 条
- `conflict_class = WORDING_DIFF`：61 条
- `confidence = 0.55`：61 条
- `source_table = memory_corrections`：62 条

每条提案通过 `metadata_json` 携带：

- `source_memory_ids`：2 条来源记忆；
- `evidence`：每条来源的 `memory_id / status / created_at / updated_at / content_sha256`；
- `source_fingerprint`、`source_watermark`、`projection_digest`；
- `expires_at`、`task_id`、`run_id`、`algorithm_version`、`rule_version`、`generation`。

### 3.2 来源记忆读取

对每条提案的两条来源记忆，重新读取 `memory_records` 的当前：

- `content`（原文）
- `status`（ACTIVE / MERGED / DELETED）
- `updated_at`
- `created_at`
- `merged_into`
- `metadata_json`

并做三项核对：

1. 当前内容 SHA-256 是否等于 generation 时记录的 `content_sha256`；
2. 当前 `status` 是否等于 evidence 中的 `status`；
3. 当前 `updated_at` 是否等于 evidence 中的 `updated_at`。

### 3.3 指纹完整性

- `source_fingerprint`：按 `sha256(json.dumps(evidence, sort_keys=True))` 重算，62/62 与存储值一致。
- `deterministic_id`：按 `jmr-{rule}-{sha256(rule + sorted(source_ids) + algorithm_version)[:16]}` 重算，62/62 与提案 ID 一致。
- 每条提案恰好有 2 条来源记忆（62/62）。
- 说明：指纹一致只证明“提案行没有被篡改”，不等于“来源记忆现在仍然没变”。后者由第 3.2 节的三项核对判断。

---

## 4. 复核分类方法

### 4.1 分类定义

| 分类 | 判定标准 |
|---|---|
| **真实冲突** | 两条记忆描述同一单值属性（如回答风格、当前岗位、当前设备），内容互斥且都可能是当前有效值，系统无法安全选择。 |
| **重复表达** | 两条记忆表达同一事实，仅措辞、粒度或补充信息不同；一条通常是另一条的子集或具体化。 |
| **明确更新** | 新记忆明确表示旧值已被替换（时间变化、用户纠正、明确“以后/改成/不再”等），且能证明是同一属性的更新。 |
| **不再可比或可能失效** | 两条记忆描述不同属性/主题，或属于互补信息、时间序列、历史快照、已合并来源，不能构成同一单值属性的二选一。 |

### 4.2 判断顺序

1. 先看两条原文是否在说同一件事（主题/属性）；
2. 再看是否同一单值属性；
3. 再看值是否互斥；
4. 再看是否有明确的时间/纠正标记；
5. 最后看来源状态是否仍可用于审核（是否 MERGED/删除/内容变化）。

### 4.3 没有采用的判断方式

- **没有**按 `conflict_class` 直接接受历史分类。历史 61 条全部是 `WORDING_DIFF`，但这个标签本身没有区分“同义表述”和“无关主题”。
- **没有**按 `confidence=0.55` 推断冲突强度。所有 61 条置信度完全相同，不能用于排序。
- **没有**把“来源已合并”直接当成“可以删除”。合并只说明 JME 已收敛，不说明历史信息无价值。
- **没有**把“文字相似”直接当成“重复”。例如“用户设备清单”与“iPhone 14 Pro 是测试设备”文字有重叠，但一个是清单，一个是用途。

---

## 5. 统计结果与历史分类对比

| 分类 | 历史报告 | 本次复核 | 差异说明 |
|---|---:|---:|---|
| 真实冲突 | 31 | **1** | 历史分类把大量互补/无关配对计为冲突；本次按“同一单值属性且互斥”重判。 |
| 重复表达 | 4 | **21** | 历史分类低估了同事实不同粒度的重复（职责、履历、偏好）。 |
| 明确更新 | 2 | **0** | 未发现能证明“同一单值属性被明确替换”的配对；带时间的履历是并列事实，不是覆盖。 |
| 不再可比或可能失效 | 25 | **40** | 历史分类未充分识别不同主题、互补信息和已合并来源。 |
| 合计 | 62 | **62** | 数量一致，分类结果不同。 |

### 5.1 分类 × 来源状态

| 分类 | 来源未变化 | 来源已 MERGED | 合计 |
|---|---:|---:|---:|
| 真实冲突 | 1 | 0 | 1 |
| 重复表达 | 13 | 8 | 21 |
| 明确更新 | 0 | 0 | 0 |
| 不再可比或可能失效 | 39 | 1 | 40 |
| 合计 | 53 | 9 | 62 |

### 5.2 来源已变化的 9 条

| 提案 ID | 复核分类 |
|---|---|
| `jmr-CONFLICT-49b358ac84ca5d3e` | 不再可比或可能失效 |
| `jmr-CONFLICT-60bdd9fea0d1a7f5` | 重复表达 |
| `jmr-CONFLICT-756556b40aa19825` | 重复表达 |
| `jmr-CONFLICT-9242eda36d0892d0` | 重复表达 |
| `jmr-CONFLICT-973c4d76baa6d5f0` | 重复表达 |
| `jmr-CONFLICT-b876f34d797ac7dc` | 重复表达 |
| `jmr-CONFLICT-c96aee106d908837` | 重复表达 |
| `jmr-CONFLICT-f01a020433985e99` | 重复表达 |
| `jmr-CONFLICT-f930f45512ca0dd3` | 重复表达 |

这 9 条的共同特征：至少一条来源在 2026-11-18T04:33:15（JME 自动合并）由 ACTIVE 变为 MERGED。内容哈希未变，但 `status` 和 `updated_at` 变了。按 `JMRReviewBridge._revalidate` 的规则，任何审核请求都会先把提案置为 `VOID` 并返回 `source_changed`。

---

## 6. 分类依据与代表案例

### 6.1 真实冲突（1 条）

**`jmr-CONFLICT-7605dbde9359b9ed`**

- A：用户偏好使用中文交流，喜欢**简洁直接**的回答。
- B：用户偏好**正式、直接、充分、有判断力**的回答。
- 判断：同属“回答风格”这一单值属性；“简洁”与“充分”存在真实张力，但也可以被解释为“简洁但充分”。因此**需要用户判断**，不能自动覆盖。
- 建议：保留两条；由负责人确认偏好优先级，或由用户给出合并后的措辞，再走 JME 正式修改流程。

### 6.2 重复表达（21 条）

代表案例：

- `jmr-CONFLICT-3bba77d8939df96b`：JME 全称/目录/技术栈/权威定位 vs “JME 为记忆权威底座”——后者是前者的摘要。
- `jmr-CONFLICT-77962935de7dd941`：“我养了两只猫，喜欢去舟山海边拍视频” vs “用户养有两只猫”——养猫事实重复。
- `jmr-CONFLICT-caf916359459a7ce`：两份 JarvisAI 长期目标清单，措辞不同但目标集合一致。
- `jmr-CONFLICT-e6a3d2de9a8b3a26`：J.A.R.V.I.S. 风格 vs “正式、直接、充分、有判断力”的偏好——同一风格的不同表述。
- `jmr-CONFLICT-eda1d4b3f17878ab`：“工作内容涉及破损、遗失、时效投诉” vs “职责包含破损、遗失、时效仲裁及理赔跟进”——后者覆盖前者。

这些不是“必须二选一”的冲突。建议后续以“忽略建议”关闭；若确实要减少冗余，应另走 JME 正式治理/合并服务，不能由 JMR 直接写。

### 6.3 明确更新（0 条）

未发现符合条件的配对。典型反例：

- `jmr-CONFLICT-842cf41f515f26aa`：2022-08 品效改善岗 vs 2024-07 省区仲裁岗——是时间序列，不是同一时点的覆盖。
- `jmr-CONFLICT-9660973fbb43ec53`：2024-07 仲裁岗 vs 2021-07–2022-07 工单岗——两段履历首尾相接。
- `jmr-CONFLICT-a65654e5b1892d3c`：“称呼先生” vs “称呼先生但不必每句”——是细化，不是替换。

历史报告中的“2 条明确更新”没有被当前原文复现。

### 6.4 不再可比或可能失效（40 条）

代表案例：

- `jmr-CONFLICT-34c161fdf3aae27d`：GLP-1 药物咨询 vs 小米音箱刷固件——主题完全无关。
- `jmr-CONFLICT-37698cf9a644cff3`：设备清单 vs iPhone 14 Pro 测试用途——清单与用途互补。
- `jmr-CONFLICT-30453b64c2fe33e1`：10 月实际值 vs 10 月目标值——实际与目标可同时为真。
- `jmr-CONFLICT-56461d67517cf521`：求职方向 vs GTX 1660 Ti 驱动——无关。
- `jmr-CONFLICT-84362e65d36b20f9`：“后续计划再去普陀山” vs “2025-06-17 已前往”——计划与已发生事件。

这类提案不需要用户二选一，也不应删除任何记忆。建议后续以“忽略建议”关闭。

### 6.5 特殊：被误标为 STATUS_CHANGE 的 1 条

**`jmr-STATUS_CHANGE-ad8dac48d74ca761`**

- A：JarvisAI 当前使用 Expo Go 开发测试，正式版本最终需要独立 iOS Build。
- B：JarvisAI 3.0 语音方向包括语音输入、实时对话、TTS、唤醒词等。

两者没有状态变化关系，属于不同主题。该条同时说明：JMR 的 `STATUS_CHANGE` 规则也会产生误配对。

---

## 7. 异常与数据特征

### 7.1 62 条来自同一次批量运行

- 62 条的 `created_at` 完全相同，精确到微秒：`2026-11-17T08:25:18.939619+00:00`。
- 62 条的 `task_id` 全部为 `DEVICE-JMR-20261117-1`。
- 62 条的 `run_id` 全部为 `device-run-1`。
- 62 条的 `expires_at` 完全相同：`2026-12-17T08:25:18.941979+00:00`。
- 61 条 `confidence` 全部为 `0.55`。

这说明它们不是 62 次独立的人类治理事件，而是一次设备测试运行的批量产物。历史报告把它们描述为“62 条历史待审核提案”是数量事实，但不应被理解为 62 个独立、经过长期积累的真实冲突。

### 7.2 检测器的系统性误配对

`WORDING_DIFF` 标签被用于所有 61 条 CONFLICT，包括明显无关的配对（GLP-1 vs 小米音箱、求职方向 vs 显卡驱动）。因此：

- 不能按 `conflict_class` 直接决定处理方式；
- 不能按 `confidence` 排序（全部相同）；
- 必须逐条读取来源原文。

### 7.3 来源状态变化

9 条提案的来源在生成后被 JME 自动合并为 MERGED。它们仍然保持 PENDING，但已经不可能通过审核：

- 内容哈希未变；
- `status` 从 ACTIVE 变为 MERGED；
- `updated_at` 变为合并时间；
- 审核会返回 `source_changed` 并置为 VOID。

这 9 条不需要人工逐条判断；应在后续授权中作为“失效收口”处理，或等待 TTL。

### 7.4 TTL 与过期

所有 62 条的 `expires_at` 都是 2026-12-17T08:25:18Z（生成后 30 天）。今天是 2026-11-18，尚未过期。到期后，任何审核都会触发 `ttl_expired` 并置为 VOID；后端状态接口也会报告 `expired_pending`。

### 7.5 没有发现数据损坏

- 62 条 `metadata_json` 均可解析；
- 62 条 rule 合法；
- 62 条证据与来源 ID 一一对应；
- 62 条指纹重算一致；
- 62 条确定性 ID 重算一致；
- 没有 CORRUPT 行。

---

## 8. 不确定性与限制

1. **语义判断由单一分析者完成。** 分类基于原文、属性关系和值关系；没有用户访谈，也没有第二个人工复核。`jmr-CONFLICT-7605dbde9359b9ed` 已标记为需要用户判断。
2. **“可能失效”不等于“已失效”。** 时间流逝本身不能证明事实失效；本次没有把任何记忆标记为失效或删除。
3. **来源已合并的 9 条**：分类明确，但“合并后的权威记忆是否完整保留原信息”需要进一步核查（CSV 中标记为“是”）。
4. **JMR 列表接口不返回处理时间。** 历史记录只能显示提案创建时间；本分析没有把创建时间伪装成处理时间。
5. **没有验证 UI 处理后的效果。** 本轮禁止实际处理，因此无法证明“忽略/确认”后的界面表现；这属于后续授权执行时的验收内容。
6. **数据库可能被其他进程修改。** 分析前后计数一致；若未来发现变化，需按时间线区分来源，不能归因于本任务。

---

## 9. 安全边界复核

| 边界 | 结论 |
|---|---|
| JMR 是否直接写 `memory_records` | 否。JMR 模块只写三张派生表（`memory_summaries` / `memory_corrections` / `memory_merges`）。 |
| JMR 是否直接写 `memory_candidates` | 否。 |
| 审核是否绕过 JME LifecycleService | 否。`JMRReviewBridge` 统一调用 `LifecycleService`。 |
| 审核身份是否被验证 | 否。使用共享 API Token；`actor` 是客户端声明，服务端记录为 `NOT_VERIFIED`。 |
| 本轮是否改变了任何提案状态 | 否。62 条仍全部为 PENDING。 |
| 本轮是否改变了任何权威记忆 | 否。ACTIVE/DELETED/MERGED 计数不变。 |
| 本轮是否修改数据库结构 | 否。Schema v6 未变。 |

---

## 10. 结论

1. 实际数量仍是 **62 条 PENDING**，与历史报告一致；但分类结果与历史报告显著不同。
2. 只有 **1 条**需要用户判断；**21 条**是重复表达；**40 条**不再可比或可能失效；**0 条**能证明为明确更新。
3. **9 条**的来源已被 JME 自动合并，任何审核都会触发 VOID。
4. 这批数据来自一次设备测试批量运行，不应被当作 62 个独立的真实冲突。
5. 本轮没有执行任何处理，没有改变提案状态或权威记忆。
6. 具体逐条依据见 `JMR-HISTORICAL-62-DETAILS.csv`；负责人决策建议见 `JMR-HISTORICAL-62-DECISION-PLAN.md`。
