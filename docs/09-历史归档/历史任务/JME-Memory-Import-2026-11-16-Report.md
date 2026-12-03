# JME 记忆导入报告 · 个人记忆档案（2026-11-14 导出）

> 操作：把 `D:\下载\个人记忆档案_隐去地址版_2026-11-14.md` 导入 JarvisAI JME 长期记忆库。
> 执行模型：Claude（WorkBuddy Agent）。执行时间：2026-11-16 10:30–10:38。

---

## 1. 结果

| 项 | 数值 |
|---|---|
| 档案章节 | 13 节（§1–§13），含健康/财务/情感三节敏感内容 |
| 拆分记忆条目 | **135 条** |
| 新导入 | **134 条** |
| 去重跳过 | 1 条（「用户很喜欢舟山…」与库内既有记忆高度重复） |
| 写入失败 | **0** |
| 库内记忆总数 | 34 → **168 条** |
| 向量索引 | 168/168 全部索引成功，0 失败，一致性 `is_consistent: true` |
| Git | 未 add / commit；`jme.db` 已被 `jme/.gitignore:8` 排除 |

按类型分布：PROJECT 41、SEMANTIC 57、EPISODIC 26、PROFILE 10。

## 2. 你怎么确认范围

导入前我确认过第 7/8/9 节（健康、财务、情感）是否入库，你选择「全部导入」。这三节共 24 条带 `metadata.sensitivity = "SENSITIVE"` 标记，便于后续按需过滤或单独处理。

## 3. 实现方式

- 走 **JME HTTP API**（`POST /api/v1/memories`），不是直连 SQLite。每条都过 `assert_writable` 凭证扫描 + 审计 + 自动嵌入。
- 去重复用项目自带的 `app/core/dedup.py`（与 `scripts/import_initial_memories.py` 同一套语义：精确哈希 + Jaccard 0.82 + 包含判定 + 0.65 吞并判定），**不覆盖、不删除任何既有记忆**。
- 每条 metadata 写入 `import_source: chatgpt_memory_export_2026-11-14` 与 `snapshot_date: 2026-11-14`，可随时按来源筛选或整体回滚。
- 档案里的过时提示（"历史快照，可能已变化"）**原样保留在条目正文中**，不替你去掉时间限定。

## 4. 验证证据

```
导入前既有记忆: 34 条
条目总数: 135 / 新导入: 134 / 重复跳过: 1 / 写入失败: 0
导入后记忆总数: 168

索引一致性: sqlite_active=168, qdrant_points=168, missing=[], orphans=[], is_consistent=true
关键词检索「普陀山」: 命中 3 条（祈姻缘 / 祈福路线 / 再次出行计划）
语义检索「我的破损考核指标」: 返回 5 条，全部为破损指标相关条目
```

## 5. 处理过程中的两个判断

1. **那 2 条缺失索引与你无关**：`c188daf…`（"我喜欢用 SQLite 做本地存储"）、`c91ba9b…`（"我从事物流快运行业…"）是 11-11 之前遗留的 PENDING 记录，本来就未入向量库，不是本次导入造成的。已用 `force=true` 全量重建一并补齐。
2. **写入守卫只拦凭证不拦 PII**：`scan_credentials` 明确排除 PII 类别（`id_card_cn`/`bank_card`/`phone_cn`/`email`），所以健康、财务这类内容不会触发拦截——这也是它能顺利入库的原因。档案声明"未收录密码、令牌"，实测也无凭证命中。

## 6. 建议

- 档案本身建议按它 §13 的方案拆分归档（PROFILE / WORK / JARVISAI_PROJECT / PRIVATE_HEALTH_FINANCE 分文件），避免下次导入又要整体过一遍。
- 记忆有保质期：债务结清状态、体重、吸烟情况、设备配置这类条目建议在变化时用 `PATCH /api/v1/memories/{id}` 更新，而不是再导一份新的造成冲突。
- 若想临时排除敏感条目出检索，可按 `metadata.sensitivity` 过滤，或降低其 importance；不建议直接删除，审计价值还在。
