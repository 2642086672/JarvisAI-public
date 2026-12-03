# JarvisAI P1 — T1.8 模型元数据自动同步与模型列表 UI 修复报告

> 执行时间：2026-11-10 +08:00
> 项目目录：`D:\JarvisAI`
> 状态：**代码与自动化测试完成 — 44 suites / 292 tests 全绿；Metro iOS Bundle 200；未提交 Git**
> 真实 AI 请求：0 次；预算：¥0.0000 / ¥20.0000。T1.7 工作区改动完整保留。

---

## 0. 结论先行（含未达标项）

| 验收项 | 结果 |
|---|---|
| 1. OpenCode Go 模型价格匹配 | **未达标（有意为之，需产品决策）**：元数据能匹配，但订阅型 Provider **不写入按量 Token 价格**（为满足第 9 条“不把订阅计费误记为按量付费”）。订阅额度价格当前只写在 `models.metadata_note` 文案里，没有结构化额度字段。 |
| 2. 价格与 Provider 对应，不跨厂商误匹配 | ✅ 精确匹配（Provider 映射 + 模型 ID），测试覆盖同 ID 跨 Provider 隔离 |
| 3. 上下文窗口填充 | ✅ |
| 4. 最大输出填充 | ✅（数据源提供时；缺失不猜测） |
| 5. Reasoning 能力识别 | ✅（data source reasoning / reasoning_options） |
| 6. 思考等级只显示真实支持项 | ✅（保留原始标度；不做统一枚举强加；默认等级无官方数据时留空） |
| 7. 未知价格仍为空 | ✅（缺失 cost → 不写价格行；UI 显示“价格待配置”） |
| 8. 手动价格不被覆盖 | ✅（is_user_modified + price_status=user_defined 双重保护，含 v4→v5 升级时旧数据标记） |
| 9. 订阅型不计入按量 | ✅（订阅 Provider 同步不写价格；元数据标注订阅口径） |
| 10. 同步失败不清空数据 | ✅（先载入目录再逐条写；失败直接返回） |
| 11. 超长名称不再逐字竖排 | ✅（Row 全量 minWidth:0 + numberOfLines + ellipsize；列表/选择器/标题均覆盖） |
| 12. iPhone 14 Pro 适配 | ⏳ 待真机 |
| 13. 原有聊天/流式/停止/SQLite/预算 | ✅ 全量回归通过 |

---

## 1. P0 — 模型列表竖向排列修复（最高优先级，已完成）

**根因**：`Row` 标题 Text 只有 `flexShrink: 1`，缺 `minWidth: 0` 与行数限制。右侧价格/标签占位后，文本容器收缩到极窄宽度，RN 逐字换行形成竖排。

**修复**：
- `src/components/ui/Row.tsx`：
  - 标题/值 `flexShrink: 1 + minWidth: 0 + numberOfLines(默认1) + ellipsizeMode="tail"`；
  - 右侧容器 `flexShrink: 1 + minWidth: 0`，不再挤压标题；
  - 新增 `subtitle` 副行（单行省略）与 `titleLines/valueLines` 可调，供“名称 / API ID / 价格 / 能力”分行展示。
- Provider 列表右下摘要、聊天顶部模型条、聊天模型/会话面板、厂商下拉右侧信息均补 `numberOfLines`/`minWidth`。
- 测试 `tests/unit/rowOverflow.test.tsx` 断言：单行、tail 省略、`minWidth: 0`、副行同样稳定、可显式多行。

## 2. 数据源（已核实结构与实测抓取）

`https://models.dev/api.json?type=all` 实际结构（2026-11-10 抓取确认）：

```json
{ "<providerSlug>": {
    "id": "slug", "name": "...", "api": "...", "doc": "...",
    "models": {
      "<modelKey>": {
        "id": "...", "name": "...", "family": "...",
        "attachment": true, "reasoning": true,
        "reasoning_options": [{ "type": "toggle" } | { "type": "effort", "values": ["low","high","max"] }],
        "tool_call": true,
        "limit": { "context": 1000000, "output": 131072 },
        "cost": { "input": 0.165, "output": 0.55, "cache_read": 0.0319, "cache_write": 0.2? },
        "canonical_model_id": "deepseek/deepseek-v4-pro", "status": "deprecated?"
      } } } }
```

- 数据源**未声明货币**；按业界惯例解释为“每百万 token / USD”，因此同步价格一律标记 `third_party` 并要求存在有效汇率（预算守护会拒绝无汇率美元请求）。
- 嵌入模型（`type:"embedding"`）跳过。
- 未接入 `models.opencode.ai` 专属端点：它需要订阅凭据且未核验响应结构；OpenCode Go 目录通过 models.dev `opencode-go` slug 匹配（含 `canonical_model_id` 尾段回退）。

## 3. 匹配规则（`modelsDevSource.ts`）

- Provider 预设 → models.dev slug 白名单（openai / deepseek / anthropic / google / zhipuai / moonshotai / minimax / alibaba / volcengine / opencode-go / xiaomi）。
- 第一轮：模型 key 或 `id` 与 API Model ID 精确相等（大小写归一、去 `models/` 前缀）。
- 第二轮：`canonical_model_id` 尾段相等。
- **绝不使用 display_name 匹配**；`custom_openai` 不参与自动匹配。
- 同一模型 ID 在不同 Provider 下独立匹配（测试覆盖“跨 Provider 不串价”）。

## 4. 数据库（v5 安全迁移）

`PRAGMA user_version` 4 → 5，全部为 ADD COLUMN：

**models**：`supports_images`、`supports_tools`、`reasoning_options_json`、`default_thinking_level`、`metadata_source`、`metadata_updated_at`、`metadata_verified_at`、`context_status`、`reasoning_status`、`is_user_modified`、`metadata_note`

**model_prices**：`cache_write_price_per_mtok`、`price_source`、`price_status`

升级时对既有行执行：
```sql
UPDATE models SET is_user_modified=1, metadata_source='user',
  context_status='user_defined', reasoning_status='unknown';
UPDATE model_prices SET price_source=source_type, price_status='user_defined';
```
→ T1.7 及以前手工录入的模型与价格永远不会被首次同步覆盖（有独立测试构造 v4 库验证）。

## 5. 同步机制（`ModelMetadataService`）

- 手动触发（Provider 编辑页“同步模型元数据”按钮），**不在聊天时联网**。
- 目录缓存 30 分钟；失败返回 `ok:false` 且**不修改任何已存数据**。
- 合并策略：
  - `isUserModified` 模型：显示名/上下文/最大输出不覆盖；能力与推理标度可补；
  - 价格：仅当无价格或现有价格非用户定义时才写入第三方 USD 价格；缺失价格不写；
  - 订阅 Provider：只写能力/限额/推理 + 提示文案，不写价格；
  - 来源：`metadata_source = models.dev:<slug>`，`metadata_updated_at = now`，`metadata_verified_at` 保持 null（未实测）。
- 订阅口径：`metadata_note` 明确“订阅额度口径，不写入按量价格，订阅月费不计入流水”。

## 6. 思考强度

- 仅同步数据源明确给出的 `reasoning_options`（toggle / effort + 真实 values，如 `low/high/max`），不把统一枚举套给所有模型。
- 默认思考等级：数据源没有官方默认值 → 留 null，不猜测。
- **不发参数**：当前 Adapter 未实现 `reasoning_effort`/`thinking` 发送，因此“识别到能力”也不会改变请求体；符合“未验证不擅自发送、不影响普通聊天”。

## 7. UI

- Provider 编辑页模型行：标题=显示名（单行省略），副行=`API ID · 上下文/输出 · 价格数值 · 价格状态 · 推理标度/能力`。
- 新增“模型元数据”区块：同步按钮 + 结果 Banner + 推理标度摘要。
- 价格状态：价格已核实 / 第三方价格 / 估算价格 / 自定义价格 / 价格待配置（unknown 不显示为 0）。
- 模型面板、厂商下拉、会话列表同步应用单行省略修复。

## 8. 核心文件

**新增**
- `src/services/database/migrations/v005ModelMetadata.ts`
- `src/services/providers/modelsDevSource.ts`
- `src/services/providers/modelMetadataService.ts`
- `src/utils/modelMetadataFormat.ts`
- 测试：`tests/unit/modelsDevSource.test.ts`、`tests/unit/modelMetadataFormat.test.ts`、`tests/unit/rowOverflow.test.tsx`、`tests/db/modelMetadataSync.test.js`

**修改**
- `src/components/ui/Row.tsx`（P0 布局 + subtitle）
- `src/types/provider.ts`（MetadataStatus / ReasoningOption / 元数据字段）
- `src/services/repositories/sqliteProviderRepository.ts`（读写新列）
- `src/services/database/migrate.ts`（v5 步骤链）
- `src/services/providers/providerCatalog.ts`（预设导入标记来源/价格状态）
- `src/stores/providerStore.ts`（同步动作、用户修改保护、价格状态）
- `src/features/providers/ProviderEditScreen.tsx`（元数据同步 UI + 分行展示）
- 各列表/选择器的单行省略
- 既有测试的 PriceEntry 字面量补齐

## 9. 质量数据

```text
Jest:        44 suites / 292 tests passed（--runInBand）
TypeScript:  0 error
Secrets:     PASS（未新增任何真实 Key）
Expo Doctor: 20/20 passed
Metro iOS:   HTTP 200，约 7,158,368 bytes（含 modelMetadataService / modelsDevSource）
```

## 10. 未完成 / 风险

| 编号 | 事项 | 说明 |
|---|---|---|
| R1 | **OpenCode Go 订阅价格未结构化** | 为避免把订阅当按量，同步不写 price；订阅额度（月度额度/套餐差异）没有数据源与字段支持。需要产品定义“额度折算”模型后才能实现 |
| R2 | models.dev 货币为推断 | 数值按 USD/百万 token 解释；若实际为其他币种，成本会偏差，需人工核对 |
| R3 | 未接 OpenCode Go 专属端点 | `models.opencode.ai` 需订阅凭据且结构未核验；当前走 models.dev slug + canonical 回退 |
| R4 | 思考参数未发送 | Adapter 未实现 reasoning_effort/thinking 注入；识别结果只用于展示 |
| R5 | 价格数值与状态同源 | 价格快照写入 model_prices，但“来源/状态”只在当前价格行；历史流水仍依赖自身价格快照 |
| R6 | Tier 价格未解析 | models.dev 的 `cost.tiers/context_over_200k` 未使用（只取基础 input/output/cache_read） |
| R7 | 真机未验收 | 长名称布局、同步按钮交互需按第 11 节确认 |

## 11. 真机验收步骤（iPhone 14 Pro）

1. 设置 → Provider 管理：确认长名称模型不再竖排，右侧摘要单行省略。
2. 进入一个已配置模型、带 presetKey 的 Provider → 点“同步模型元数据”。
3. 核对：模型名称变为目录名称（若未被用户改过）、上下文/最大输出被填充、推理标度显示真实等级；价格状态显示“第三方价格”。
4. 手动改一个模型名称/上下文并保存 → 再次同步 → 确认不被覆盖。
5. 手动保存一个 CNY 价格 → 再次同步 → 确认价格未变（自定义价格）。
6. 订阅型 Provider（OpenCode Go）同步 → 确认不生成价格，显示订阅口径提示。
7. 断网后点同步 → 确认提示失败且模型数据不变。
8. 聊天页仍正常：流式、停止、重试、模型切换、预算流水。
9. 深色/浅色各验证一遍。

工作区未提交，等待真机验收后统一 Git 提交。
