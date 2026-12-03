# JarvisAI P1 — T1.7 聊天体验优化与聊天页面 UI 重构报告

> 执行时间：2026-11-10 +08:00
> 项目目录：`D:\JarvisAI`
> 状态：**功能完成 — 40 suites / 268 tests 全绿；Metro iOS Bundle 200；未提交 Git**
> 真实 API 调用：0 次。预算：¥0.0000 / ¥20.0000。工作区既有 T1.5/T1.6/T1.6.2 改动全部保留。

---

## 1. 实际完成的功能

### P0 聊天页面 UI 重构
- 顶部标题区变为可点击按钮：显示当前会话标题 + 状态（生成中/模型），点击弹出「切换会话」面板（右下方小箭头提示）。
- 「切换会话」面板（原生 pageSheet）：
  - 会话搜索（标题 + 最后一条消息，模糊匹配）；
  - 列表展示标题、最后消息预览、当前会话 ✓、模型归属提示；
  - 顶部 `＋ 新建会话`；底部「设置」入口；
  - 点击会话即切换并关闭，输入草稿清空。
- 模型条改为两行：模型名 + `服务商 · 计费类型 · 点击切换`；未配置时引导去 Provider 管理。
- 模型选择改为页内原生面板（不再跳页）：
  - 搜索（模型名 / API Model ID / 服务商 / 品牌别名）；
  - 最近使用（最多 4 条，单独分组）；
  - 按 订阅服务 / 按量付费 / 自定义 分组；
  - 每行显示 ✓ 当前、服务商、模型 ID、价格缺失提示；
  - 选择后写会话 model_id、默认模型，并同步最近使用。
- MessageBubble：
  - 仅在 `isMock` 时显示「模拟」标签（真实回复不再误标）；
  - 「正在生成…」文案修正；
  - 错误消息内联「重试」按钮（等价重新生成 = 新预算预留）。
- 保持：Markdown、代码块、长消息滚动、流式更新、停止生成、复制、删除、重新生成、加载态、错误 Banner、欢迎空态。

### P1 模型与会话快捷切换
见 P0；不再进入 `/model-picker` 才能换模型（该页面仍保留，设置页入口可用）。

### P2 Provider 厂商下拉
- Provider 编辑/创建页「高级设置」内的厂商分段控件替换为 **厂商预设下拉**：
  - pageSheet 面板，按订阅 / 按量 / 自定义分组；
  - 顶部搜索（中文/英文/别名/模型系列，模糊）；
  - 选择后自动填充：名称、Base URL（未验证预设不预填，保留 `https://` 并自动展开高级设置）、Chat 路径、Models 路径、计费类型、preset_key、创建态预设模型勾选。
- `/providers/new` 目录页新增独立「搜索厂商」输入（与 URL 识别分离），输入时实时过滤三组并可直达创建。

### P3 统一模糊搜索
- 新增 `src/utils/fuzzySearch.ts`（无第三方依赖）：
  - NFKC 归一化、大小写不敏感、分隔符归一；
  - 多关键词必须全部命中、顺序无关；
  - 匹配层级：精确 100 → 前缀 → 子串 → 有序子序列（允许少量跳跃）；
  - 空查询返回全部；按得分降序。
- Provider 目录补齐 `aliases`（品牌中英文/系列/模型别名），模型目录补齐模型级 aliases。
- 新增 **小米 MiMo** 候选：`xiaomi` / `小米` / `mimo` / `xiaomi mimo` / `小米 mimo` 均可命中；因未核验官方端点、模型 ID、价格，明确标记 `unverified` 且不预填端点/价格（模型 `mimo-v2-flash` 为可编辑占位候选）。
- 应用范围：厂商目录页、厂商下拉、聊天模型面板、会话切换搜索、`/model-picker` 页。

## 2. 核心修改文件

**新增**
- `src/utils/fuzzySearch.ts`
- `src/features/providers/VendorPickerModal.tsx`
- 测试：`tests/unit/fuzzySearch.test.ts`、`tests/unit/chatQuickSwitch.test.tsx`、`tests/unit/messageBubbleRetry.test.tsx`

**修改**
- `src/features/chat/ChatScreen.tsx`（标题会话面板、模型面板、搜索、重试接线、样式）
- `src/components/chat/ChatHeader.tsx`（标题可点击 + 下拉指示）
- `src/components/chat/MessageBubble.tsx`（模拟标签条件化、生成文案、错误重试）
- `src/components/chat/ChatList.tsx`（onRetry 透传）
- `src/features/providers/ProviderCatalogScreen.tsx`（独立厂商搜索 + 模糊 + 分组联动）
- `src/features/providers/ProviderEditScreen.tsx`（厂商下拉接入、自动填充）
- `src/features/chat/ModelPickerScreen.tsx`（模糊搜索）
- `src/services/providers/providerCatalog.ts`（aliases、Xiaomi MiMo 候选、模型 aliases）
- `tests/unit/providerCatalog.test.ts`、`providerCatalogScreen.test.tsx`、`providerEditScreen.test.tsx`（适配新目录与下拉）

## 3. UI 重构前后对比

| 区域 | 之前 | 现在 |
|---|---|---|
| 顶部标题 | 静态文本 + 独立「会话列表」图标 | 标题可点击 → 会话面板（搜索/切换/新建/设置） |
| 模型切换 | 跳转 `/model-picker` 全页 | 页内原生面板：搜索 + 最近 + 订阅/按量/自定义分组 |
| 厂商选择 | 四个分段按钮 | 搜索下拉面板，按计费类型分组，自动填充 |
| 消息标签 | 助手消息始终显示「模拟」 | 仅模拟回复显示；真实回复干净 |
| 错误恢复 | 长按菜单 | 气泡内联「重试」+ 长按菜单保留 |
| 厂商搜索 | 仅名称前缀匹配 | 中英文/别名/多词/子序列模糊 |

## 4. 自动化测试

```text
40 suites / 268 tests passed（--runInBand）
新增覆盖：
- 模糊搜索（NFKC、大小写、中文/英文/别名、多词组合、子序列、排序）
- 聊天快捷切换（标题 → 会话面板、搜索无结果、新建；模型面板搜索切换并写默认模型）
- 消息错误内联重试（error 显示、done 隐藏、无回调不渲染）
- 厂商下拉（搜索“小米 mimo”并选中后自动填充；未验证预设不预填端点）
- 目录搜索（小米/xiaomi/mimo/多词均命中；计数与分组更新）
```

## 5. TypeScript

`npx tsc --noEmit` → **0 error**。

## 6. Expo Doctor

`20/20 checks passed. No issues detected!`

## 7. Metro iOS Bundle

`HTTP 200`，约 **7,122,295 bytes**，bundle 内含 `VendorPickerModal / fuzzySearch / ChatScreen`（30 处引用）。Bundle 成功不等于真机验收通过。

## 8. 尚未完成 / 已知事项

| 编号 | 事项 | 说明 |
|---|---|---|
| R1 | 小米 MiMo 未验证 | 无官方 OpenAI 兼容端点/模型/价格依据；仅作为可编辑候选，需用户按官方文档填写，聊天在补齐地址+模型+价格前不会发送 |
| R2 | 目录其他厂商价格仍为文档整理 | 与 T1.6.2 相同，UI 已提示“以官方文档为准”，未本机实测 |
| R3 | 会话搜索范围 | 当前搜索标题 + 最后一条消息，不检索整段历史（避免大表全量扫描） |
| R4 | 模型面板“最近使用”上限 4 条展示 | 存储仍为 8 条（app_settings JSON），面板按空间截断展示 |
| R5 | 消息重试直接重新生成 | 不弹二次确认；成本由预算预留与流水保证 |
| R6 | 动画 | 仅使用原生 pageSheet 过渡，未加入自定义动画（性能优先） |

## 9. iPhone 真机验收步骤

1. 打开聊天页：顶部显示「JarvisAI / 会话标题 · 模型状态」。
2. 点标题：弹出会话面板；输入关键词过滤；点「＋ 新建会话」创建并关闭；点历史会话切换；点「设置」进入设置。
3. 点模型条：页内模型面板出现；输入 `deepseek`、`通义`、`mimo` 验证搜索；点最近使用或列表模型切换；返回后顶部模型名变化。
4. 发送消息：验证流式输出、停止生成、长按复制/重新生成/删除。
5. 制造一次失败（如断网或错误 Key）：错误气泡显示「重试」，点击后发起新请求（预算流水新增一条）。
6. 进入 设置 → Provider 管理 → 添加服务商：输入「小米」或「xiaomi mimo」确认候选出现；进创建页 → 高级设置 → 厂商预设，搜索并选择小米 MiMo，确认名称自动填充、地址为空需手填。
7. 深色/浅色主题各走一遍上述 2–4。
8. 杀进程重启：会话、模型默认值、最近使用仍保留。

工作区未提交（按指令等待验收）。真实 API 仅在用户点击发送/连接测试时发生。
