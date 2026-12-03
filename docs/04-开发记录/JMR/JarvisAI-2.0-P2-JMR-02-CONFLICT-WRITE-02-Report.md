# JMR-02 CONFLICT WRITE 02：WORDING_DIFF 单类别分类写入闭环报告

**任务编号：** JMR-02-CONFLICT-WRITE-02
**任务名称：** WORDING_DIFF 单类别分类写入闭环
**任务类型：** 核心功能开发
**指定执行模型：** HY4
**实际执行模型：** Muse Spark（Claude Muse 兼容环境）
**附加模型：** 无。

**任务状态：** 已批准并执行
**批准基线：** JMR-02-CONFLICT-WRITE-01 的 BLOCKED 结果继续作为开发前基线

## 1. 任务目标

完成实际功能链路：`find_conflict_pairs()` → `ConflictPair` → `JMRService` → `metadata_json` → `DerivedStore` → `JMRQueryService` → `list_conflicts(conflict_class="WORDING_DIFF")`。当前合法的冲突检测结果必须携带 `WORDING_DIFF`，写入后能够被现有查询服务真实读取和过滤，而不是依赖手工构造的数据库记录。

## 2. 开发前 Git 与工作区状态

- 分支：`main`
- HEAD：`bd3361b987d9865f853fc61dfc10a0819d757499`
- 工作区条目数：244
- 开发前、工作区未做重置、清理、暂存或提交。JMR-02-CONFLICT-WRITE-01 报告保留，未覆盖、未删除、未改写其 BLOCKED 结论。
- JMR-01 状态保持 `SKIPPED / NOT VERIFIED`，本轮未改写 JMR-01 状态。

## 3. WordING_DIFF 映射依据及负责人裁定说明

负责人正式裁定：当前 `find_conflict_pairs()` 识别的同一主题表述不一致、需要人工确认的检测结果统一归类为 `WORDING_DIFF`。

本轮明确不生成以下三种分类：

- `FACT_CONFLICT`
- `TIME_UPDATE`
- `INSUFFICIENT_INFO`

历史缺少 `conflict_class` 的记录继续保持未分类。本轮没有扫描生产数据库，也没有对历史记录做回填或重分类，因此未把任何历史记录错误地补成 `WORDING_DIFF`。

## 4. 修改文件和具体修改内容

### 4.1 `jme/app/jmr/detectors.py`

- `ConflictPair` 新增字段 `conflict_class: str = "WORDING_DIFF"`。
- `find_conflict_pairs()` 的合法构造点显式传入 `conflict_class="WORDING_DIFF"`。
- 没有改变 `_is_conflict` 的检测条件、相似度阈值、排除规则、排序行为、reason 文案或 confidence。

### 4.2 `jme/app/jmr/service.py`

- 从 `app.jmr.detectors` 导入 `ConflictPair` 类型。
- 在 CONFLICT 写入前读取 `pair.conflict_class`。
- 只有值严格等于已批准的 `WORDING_DIFF` 时，才把分类与 confidence 一起写入现有 `metadata_json`。
- 若分类缺失、为 `None` 或不是 `WORDING_DIFF`，该 CONFLICT PAIR 不调用 `emit()`，写入 `DENIED` 审计行，`failure_reason` 为 `conflict_class_not_approved:<repr(value)>`。这表示不会把缺失或非法分类静默转换成 `WORDING_DIFF`，也不会生成伪造的正常分类。
- 其他提案类型没有额外写入 `conflict_class`。

### 4.3 测试文件

- `jme/tests/test_jmr_detectors.py`
  - 现有冲突检测断言增加 `conflict_class == "WORDING_DIFF"`。
  - 增加三类未批准分类不等于当前检测结果的断言，确认当前 detector 不会误生成 `FACT_CONFLICT`、`TIME_UPDATE`、`INSUFFICIENT_INFO`。
- `jme/tests/test_jmr_service.py`
  - 真实服务写入断言增加 `metadata["conflict_class"] == "WORDING_DIFF"`、`confidence == 0.55`、来源 ID 顺序和 `JMRQueryService` 过滤检查。
  - 查询断言确认 `WORDING_DIFF` 返回真实写入的冲突数量，三种未批准分类均返回 0。
  - 增加 `_detect_with_class()` 辅助函数及 `test_conflict_with_missing_or_unapproved_class_is_not_written()`：缺失分类和 `FACT_CONFLICT` 都不会形成 CONFLICT 写入。
  - 非冲突的 STATUS_CHANGE 优先级测试保留，未被该辅助路径影响。

## 5. 完整数据传递链

```text
find_conflict_pairs(rows, max_similarity, exclude_pairs)
  -> ConflictPair(
       memory_id_a,
       memory_id_b,
       reason,
       confidence=0.55,
       conflict_class="WORDING_DIFF"
     )
  -> JMRService._detect()
  -> JMRService._write()
  -> strict check: conflict_class == "WORDING_DIFF"
  -> meta(ids, "CONFLICT", {"confidence", "conflict_class"})
  -> build_metadata(..., extra=...)
  -> metadata_json["conflict_class"] = "WORDING_DIFF"
  -> DerivedStore.upsert_correction(metadata_json=...)
  -> JMRQueryService.list_conflicts(conflict_class="WORDING_DIFF")
```

该链路从真实内存记录检测开始，经 service partner校验和真实数据库写入，最后由查询服务过滤返回。测试中的手工 metadata 只用于构造非法输入以验证拒绝路径，不是成功写入的证据。

## 6. metadata_json 实际写入证据

隔离库真实服务测试 `test_std3_conflict_produces_correction_and_db_level_exclusion` 对数据库中的 `memory_corrections.metadata_json` 做 JSON 解码，并断言：

- `rule == "CONFLICT"` 的行存在。
- `conflict_class == "WORDING_DIFF"`。
- `confidence == 0.55`，保持当前冲突检测器的既有置信度。
- `source_memory_ids` 与排序后的两个来源记忆 ID 一致。

查询证据：

- `JMRQueryService.list_conflicts(conflict_class="WORDING_DIFF").total == len(conflict_pairs)`。
- 对 `FACT_CONFLICT`、`TIME_UPDATE`、`INSUFFICIENT_INFO` 的过滤结果均为 0。
- 因此本轮不是仅写入一个未被消费的字段，而是写入后已被现有查询接口真实读取。

## 7. 测试计划、命令和实际结果

正式统一入口命令：

```bash
/d/JarvisAI/jme/.venv/Scripts/python.exe /d/JarvisAI/jme/scripts/run_tests.py
```

通过 `jme/.venv` 运行，未使用 `--noconftest`，未改动门禁、测试配置或公共测试基础设施。

定向尝试 `-k test_std3_conflict_produces_correction_and_db_level_exclusion or test_conflict_with_missing_or_unapproved_class_is_not_written` 时，P0 门禁明确因收集数低于 27/40 下限而拒绝（`collected=2`，`EXIT=2`），本轮没有改动门禁或测试要求绕过该限制，因此定向执行没有被宣称为正式测试通过。随后使用统一入口完成正式运行：

- 正式收集结果：`3 failed, 510 passed, 1 warning`
- 本轮新增冲突链路后相比先前基线多通过 1 个测试；该新增通过项对应新增的 `test_conflict_with_missing_or_unapproved_class_is_not_written`。
- 三个既有失败仍在：
  1. `test_std1_duplicate_threshold_is_effectively_applied`
  2. `test_build_metadata_fixed_keys_and_extra`
  3. `test_std9_pause_then_resume_succeeds`

本轮没有为掩盖上述失败而改变测试预期、断言阈值或门禁。

## 8. 是否存在新增回归

未发现本轮引入的新增失败：

- 本轮修改前后统一入口失败数均为 3。
- 失败均为 REVIEW-02 已确认的既有 JMR 失败。
- 通过数由 509 增至 510，与新增真实写入断言及拒绝路径测试一致。
- 未在测试中提高原冲突检测阈值、排序或排除规则。
- `store_class` 以外的非 CONFLICT 写入保持不变；测试继续检查 STATUS_CHANGE 与 CONFLICT 的数据库层互斥。

## 9. 修改前后 SHA-256

### 修改前

| 文件 | SHA-256 |
|---|---|
| `jme/app/jmr/detectors.py` | 2cc7aac162a56263bc072407ce26b28c65f7e58aaae6ba1dad8a97851f900e00 |
| `jme/app/jmr/service.py` | ae980e24e307d1f8c0f17fda02082c08665569f245344419925ce546b636605c |
| `jme/tests/test_jmr_detectors.py` | 9d3fc19054be860c9bd47f20fb236e43b8d1f64373bcca143b2a26e7c3f4f9b3 |
| `jme/tests/test_jmr_service.py` | 8b3c3c283fee84847414239a33b6789ec79413a714e3a6fc42bf951497441534 |

### 修改后

| 文件 | SHA-256 |
|---|---|
| `jme/app/jmr/detectors.py` | a36bdb7269ed5fcecf68bc40d42e34b8e459bdbdc90ba9553d18d5260cd581cd |
| `jme/app/jmr/service.py` | accfce9c440485b630ff849d83b36bbe169bd54b0a5ee94494fe10223a9a7a00 |
| `jme/tests/test_jmr_detectors.py` | aefa9c07337eea4093ee9fa020eefc174631b089b311a2bf00f563fc6ee6328d |
| `jme/tests/test_jmr_service.py` | 70bfb564ac0653da381e2772fa74d8e66d7fef1b85614149917e0bd9cd957bb2 |

## 10. 授权范围检查

本轮只修改了授权范围内的四个文件：

- `jme/app/jmr/detectors.py`
- `jme/app/jmr/service.py`
- `jme/tests/test_jmr_detectors.py`
- `jme/tests/test_jmr_service.py`

未修改：

- `store.py`
- `query.py`
- `jme/app/schemas/jmr.py`
- 数据库 Schema 或 Migration
- P1 生产治理或 `p1_tasks`
- `main.py`、`container.py`、HTTP 路由
- P0 门禁、公共测试配置或 CI 配置
- JKG、JPA、JMR-03

## 11. 生产数据库访问情况

未访问、连接、读取、哈希或修改任何生产数据库。未启动生产治理。测试使用现有隔离临时数据库和项目正式统一测试入口。

## 12. 未完成事项和遗留风险

1. 历史缺少 `conflict_class` 的记录继续保持未分类；按照负责人裁定，没有回填，也没有推断。
2. `FACT_CONFLICT`、`TIME_UPDATE`、`INSUFFICIENT_INFO` 仍未实现；如需未来生成，必须另行裁定映射并追加开发授权。
3. 统一入口仍有三个既有 JMR 失败，未在本轮修复；它们不在本轮授权范围的预期修改内。
4. 非法或缺失的 CONFLICT 分类现在不会写入，并会记录 DENIED 审计；调用方仍需要消费该审计信息，不能把“无提案”误读为“没有冲突”。
5. 查询层当前仍返回手工注入的其他三类分类的空结果；这不代表 detector 先前能生成这些分类。

## 13. 最终结论

**CONDITIONAL**

WORDING_DIFF 的真实检测、传递、写入和查询闭环已经完成，并由真实隔离库测试验证；但正式统一入口仍存在三项既有 JMR 失败，因此不能宣称全部测试通过。

**不是 PASS 的原因：** 任务书要求“对应测试全部通过”且“没有新增失败”。本轮没有新增失败，但实际统一入口仍为 `3 failed, 510 passed`，存在既有失败。

**不是 BLOCKED 的原因：** 负责人已批准 WORDING_DIFF 单类映射，授权文件足够完成本轮链路，且没有生产数据库、门禁或授权阻断。

## 14. 停止声明

本任务已停止。没有进入 JMR-03，没有 HTTP 或 Container 集成，没有生产环境操作。

等待负责人审阅本报告并批准下一阶段。

---

## 核心功能验证摘要

- `WORDING_DIFF` 已写入真实 `metadata_json`，不是仅在内存中传递。
- 查询服务 `list_conflicts(conflict_class="WORDING_DIFF")` 已读到真实写入结果。
- `FACT_CONFLICT`、`TIME_UPDATE`、`INSUFFICIENT_INFO` 未被 detector 生成。
- 缺失/非法分类不会被静默改成 `WORDING_DIFF`。
- 历史未分类记录未被回填。
- 本任务未访问生产数据库。
- 本任务未修改任何门禁或公共配置。
- 本任务未覆盖其他 Agent 的既有未提交工作。
