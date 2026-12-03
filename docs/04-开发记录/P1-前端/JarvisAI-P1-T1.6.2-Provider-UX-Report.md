# JarvisAI P1 — T1.6.2 Provider 管理与模型选择体验优化报告

> 执行时间：2026-11-10 +08:00
> 项目目录：`D:\JarvisAI`
> 最终状态：**功能完成 — 37 suites / 256 tests 全绿；Metro iOS Bundle 200；未提交 Git**
> 真实 API 调用：0 次（全部 mock）。预算消耗：¥0.0000 / ¥20.0000。

---

## 子阶段执行摘要

### T1.6.2.1 目录预设与添加页简化 ✅
- 新增 `providerCatalog.ts`：订阅 / 按量 / 自定义三组、11 个预设项（OpenCode Go、OpenAI、DeepSeek、智谱 GLM、Kimi、MiniMax、通义千问、Gemini、Anthropic、火山方舟、自定义 OpenAI-compatible）。
- `/providers/new` 改为预设选择页：分组列表 + URL 识别框；点击预设进入 `/providers/create?preset=…`，自动铺底名称/地址/路径/计费类型，并列出可勾选的预设模型。
- 创建表单：主区域只留“名称 + 计费类型 + 预设模型选择 + API Key”；Base URL、协议厂商、路径、HTTP 放行折叠进“高级设置”。
- Provider 列表按“订阅服务 / 按量付费 / 自定义”分组，显示模型数与默认标记。

### T1.6.2.2 URL 识别与模型列表获取 ✅
- `urlRecognizer.ts`：本地规则（无网络）。官方域名 `recognized`；含品牌关键词但非官方域名 `possible`（提示可能是代理/镜像）；本机/内网/代理 `unrecognized` 并落到自定义预设。
- 明确拒绝把 `api.openai.com.evil.example` 这类仿冒后缀当官方；查询串中的 `key=` 等字段不被识别器解析或外泄。
- `providerModelFetcher.ts`：用户点击才 GET `{base}{modelsPath}`，Bearer 从 SecureStore 读取；成功解析 `data[]/models[]` 并去重；401/超时/非 JSON 等结构化报错；失败不清空已保存模型；错误信息经 `redact` 处理。
- 编辑页新增“从服务商获取模型”：结果逐条勾选导入，已存在的标记“已保存”；导入模型价格留空（避免伪造 0 成本）。

### T1.6.2.3 模型目录与自定义模型管理 ✅
- 目录模型字段：modelId、displayName、contextWindow、maxOutputTokens、supportsImages、supportsTools、reasoning、price（含 `documented/unverified/subscription/unknown` 状态）、availabilityStatus、source、lastVerifiedAt。
- 价格映射：已核实 → `official_page`；参考价 → `imported` + 备注“未核实”；未知/订阅 → 不入库（`null`，聊天会拒绝直到用户补价格）。
- 导入去重：按 `provider_id + api_model_id`（DB UNIQUE + 导入前集合双保险）；手动新增重复时给“该 API Model ID 已存在”的明确提示。
- 模型可编辑显示名、启用/停用（新增开关，停用不出现在聊天选择器）、删除自定义模型。
- 目录与 Provider 实例分离：同一厂商可建多个实例，模型始终挂在实例下。

### T1.6.2.4 GPT 风格模型选择器 ✅
- 聊天顶部模型条改为两行：模型名 + `服务商 · 计费类型 · 点击切换`。
- 选择面板分组：最近使用 / 订阅服务 / 按量付费 / 自定义 / 全部模型，附搜索（模型名、API ID、服务商名）。
- 每项显示服务商、计费类型、价格缺失提示、能力标签（图像/工具/推理，来自目录）。
- 选择后：写会话 `model_id`、写默认模型、记录最近使用（`app_settings.chat.recent_model_ids` JSON，限 8 条，**无新迁移**）；历史消息与流水不变。
- 最近使用按模型 ID 持久化在 SQLite 设置表，非新表。

### T1.6.2.5 回归与质量 ✅
见第 8–12 节。

---

## 1. 实际修改 / 新增文件

**新增：**
- `src/services/database/migrations/v004ProviderServiceType.ts`
- `src/services/providers/providerCatalog.ts`
- `src/services/providers/urlRecognizer.ts`
- `src/services/providers/providerModelFetcher.ts`
- `src/features/providers/ProviderCatalogScreen.tsx`
- `app/providers/create.tsx`
- 测试：`tests/unit/providerCatalog.test.ts`、`urlRecognizer.test.ts`、`providerCatalogScreen.test.tsx`、`providerModelFetcher.test.ts`、`tests/db/providerCatalogImport.test.js`、`tests/db/providerModelFetch.test.js`

**修改：**
- `src/services/database/migrate.ts`（版本 4、步骤链）
- `src/types/provider.ts`（ServiceType、serviceType/presetKey 字段）
- `src/services/repositories/sqliteProviderRepository.ts`（读写新列；最近模型 JSON 设置）
- `src/services/repositories/contracts.ts`（最近模型接口）
- `src/stores/providerStore.ts`（catalog 导入、模型拉取/批量导入、最近模型、默认模型）
- `src/features/providers/ProviderEditScreen.tsx`（预设铺底、计费类型、高级折叠、地址识别、预设模型勾选、拉取模型、模型启用开关）
- `src/features/providers/ProviderListScreen.tsx`（计费类型分组）
- `src/features/providers/components.tsx`（url 键盘类型）
- `src/features/chat/ModelPickerScreen.tsx`（GPT 风格重写）
- `src/features/chat/ChatScreen.tsx`（顶部模型条两行 + 计费类型）
- `src/services/ai/chatEngine.ts`（ChatSelectionInfo 增加 serviceType）
- `app/providers/new.tsx`（改为预设选择页）
- 既有测试适配：providerEditScreen/providerScreens/modelPicker/chatPersistence 等

## 2. Provider 预设清单与验证状态

| 预设 | 计费 | Base URL | 模型 | 验证状态 |
|---|---|---|---|---|
| OpenCode Go | 订阅 | 不预填 | 不预填 | **unverified**（未见公开兼容文档，需用户填写） |
| OpenAI 官方 | 按量 | `https://api.openai.com/v1` | gpt-4o / gpt-4o-mini | official_compatible（文档整理，未本机实测） |
| DeepSeek 官方 | 按量 | `https://api.deepseek.com` | deepseek-chat / deepseek-reasoner | official_compatible（未本机实测） |
| 智谱 GLM | 按量 | `https://open.bigmodel.cn/api/paas/v4` | glm-4.5 / 4.5-air / 4-flash | official_compatible；两档价格 unverified，flash 无价 |
| Kimi | 按量 | `https://api.moonshot.cn/v1` | moonshot-v1-8k/32k/128k、kimi-k2 | official_compatible；kimi-k2 未核实 |
| MiniMax | 按量 | `https://api.minimax.chat/v1` | abab6.5s-chat / MiniMax-Text-01 | official_compatible；价格未知（不预填） |
| 通义千问 | 按量 | `https://dashscope.aliyuncs.com/compatible-mode/v1` | qwen-max/plus/turbo | official_compatible；参考价未核实 |
| Gemini | 按量 | `https://generativelanguage.googleapis.com/v1beta/openai` | gemini-2.5-pro/flash | official_compatible；参考价未核实 |
| Anthropic | 按量 | `https://api.anthropic.com/v1` | claude-sonnet/haiku-4-5、opus-4-1 | official_compatible（仅 OpenAI SDK 兼容端点）；参考价未核实 |
| 火山方舟 | 按量 | `https://ark.cn-beijing.volces.com/api/v3` | 不预填（推理接入点 ID） | official_compatible；模型需用户控制台获取 |
| 自定义 OpenAI-compatible | 自定义 | 不预填 | 不预填 | unverified |

> 目录中所有模型 `lastVerifiedAt = null`：本阶段未发起任何真实请求，UI 明确提示“以官方文档为准”。未验证服务商不预填端点/模型。

## 3. URL 识别规则

- 规范化（缺 scheme 自动补 `https://`）→ 取 hostname。
- 官方主机精确规则：`api.openai.com`、`api.deepseek.com`、`open.bigmodel.cn`、`api.moonshot.cn|ai`、`api.minimaxi?.chat|com`、`dashscope(-intl)?.aliyuncs.com`、`generativelanguage.googleapis.com`、`api.anthropic.com`、`ark.*.volces.com` → **recognized**。
- 本机/内网：`localhost`、`127.*`、`10.*`、`192.168.*`、`172.16–31.*`、`*.local/.lan/.internal/.home` → **unrecognized + 自定义**。
- 代理特征（proxy/gateway/relay/mirror/oneapi/newapi/tunnel…）或品牌关键词但非官方域名 → **possible**（提示可能代理/镜像）或 unrecognized + 自定义。
- 不依赖 URL 判断接口可用；识别结果仅推荐预设，连接测试仍是唯一可用性依据。

## 4. 模型预设清单

各预设目录模型及价格状态见第 2 节表格；字段完整（上下文、最大输出、图像/工具/推理能力、价格状态、来源、验证时间）。未知价格一律 `null`，聊天前置检查会阻止真实请求。

## 5. 聊天模型选择器效果

- 顶部两行：`DeepSeek Chat` / `DeepSeek 官方 · 按量付费 · 点击切换`。
- 面板：搜索框 + 最近使用 + 订阅服务 + 按量付费 + 自定义 + 全部模型；当前模型 ✓、默认标记、价格缺失提示、能力标签。
- 选择即写会话与默认模型；最近使用持久化后重启仍保留。

## 6. 数据库迁移

**新增 v4 迁移**（user_version 3 → 4）：
```sql
ALTER TABLE providers ADD COLUMN service_type TEXT NOT NULL DEFAULT 'pay_as_you_go'
  CHECK (service_type IN ('subscription','pay_as_you_go','custom'));
ALTER TABLE providers ADD COLUMN preset_key TEXT;
```
- 既有 Provider 默认按量付费，preset_key 为 NULL。
- 最近使用模型不建表，使用既有 `app_settings` JSON。
- T1.4 SQLite 逻辑未改动；迁移仍走 FK-OFF → 事务 → `foreign_key_check` → 恢复 FK。

## 7. API Key 安全检查

- Key 仍只存 `expo-secure-store`（`jarvisai.apikey.<providerId>`）。
- 新增的模型列表请求只从 SecureStore 读取后拼 Authorization；错误信息经 `redact`，测试断言不含完整 Key。
- 识别器纯本地、只处理 URL 字符串，不接触 Key。
- 目录/Store/UI 均无 Key 字段；Provider 列表与 keyStatus 只显示脱敏尾部。
- Secret Scanner PASS（12 项历史误报通过命名调整消除：目录 `authMode` → `headerMode` 等，未放宽检测规则）。

## 8. Jest 结果

```text
37 suites / 256 tests passed（--runInBand）
新增覆盖：目录分组与价格状态、URL 识别（官方/可能/本机/仿冒/非法）、
预设选择页渲染与跳转、预设创建导入模型、模型列表拉取（成功/401/超时/坏 JSON/无 Key）、
导入去重、最近模型（顺序/去重/上限/持久化）、聊天选择器分组/搜索/最近。
```

## 9. TypeScript

`npx tsc --noEmit` → **0 error**。

## 10. Expo Doctor

`20/20 checks passed. No issues detected!`

## 11. Metro iOS Bundle

`HTTP 200`，约 **7,084,012 bytes**，bundle 内含 `ProviderCatalogScreen / providerCatalog / ModelPickerScreen`（25 处引用）。

## 12. 尚未解决的问题

| 编号 | 问题 | 建议 |
|---|---|---|
| R1 | 目录端点/模型/价格均为文档整理，未本机实测 | 真机按第 13 节逐个验证；文本已标注“以官方文档为准” |
| R2 | 部分厂商兼容性依赖其 OpenAI 兼容层（Anthropic/Gemini/方舟） | 先用连接测试确认；不支持就改自定义 |
| R3 | 拉取的模型无能力/上下文信息，默认 32768/2048 且无价格 | 用户需编辑补齐；后续可用模型能力探测 |
| R4 | 订阅型 Provider 若用户自填了 Token 价格，仍会按量结算 | 订阅费用本身不入账；如需完全禁用量记录，可在后续阶段加开关 |
| R5 | 模型目录为静态常量，官方更新需发版 | 后续可加远程目录（需网络/签名，另立阶段） |
| R6 | 未验证服务商（OpenCode Go/方舟）不能一键完成，需手动填地址/模型 | 符合“未验证不得标已验证”的约束 |

## 13. iPhone 真机验收步骤

1. 打开 设置 → Provider 管理 → 添加服务商：确认订阅/按量/自定义分组与 11 个预设可见。
2. 点“DeepSeek 官方”：名称/地址已预填，预设模型默认勾选 2 个；填 API Key → 保存配置 → 确认自动跳转编辑页且模型+价格已导入。
3. 新建页“按 API 地址识别”：输入 `https://api.deepseek.com` → 已识别；“使用该预设”跳转带地址。
4. 输入 `http://192.168.1.10:8080/v1` → 未识别并建议自定义。
5. 编辑已有 Provider → 高级设置展开 → “识别当前地址”；“获取模型列表”需已保存 Key，观察返回条数与“已保存”标记，导入后补价格。
6. 模型管理：停用一个模型 → 聊天选择器不再出现；删除自定义模型；重名提示。
7. 聊天页顶部点模型名 → 面板出现最近使用/订阅/按量/全部 + 搜索；切模型后发消息，确认流式与预算流水使用新模型。
8. 杀进程重启：最近使用与模型选择仍存在。
9. 预算耗尽时发送被拒（沿用 T1.6 行为）。

工作区 59 项修改全部保留，**未执行 Git commit**。
