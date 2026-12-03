# JarvisAI P1 — T1.8-B Persona 人格系统开发报告

- **日期**：2026-11-10
- **类型**：实际功能开发
- **真实 AI API 调用次数**：0
- **真实预算消耗**：0（全部使用 Mock / Node SQLite / 内存测试）
- **Git 提交**：未提交，保留工作区

---

## 1. 实际修改文件

### 新增
- `src/types/persona.ts`
- `src/services/personas/builtinPersonas.ts`
- `src/services/database/migrations/v006Persona.ts`
- `src/services/repositories/sqlitePersonaRepository.ts`
- `src/services/repositories/personaRepositoryProvider.ts`
- `src/services/ai/personaPromptBuilder.ts`
- `src/stores/personaStore.ts`
- `src/features/personas/components.tsx`
- `src/features/personas/PersonaListScreen.tsx`
- `src/features/personas/PersonaEditScreen.tsx`
- `app/personas.tsx`
- `app/personas/edit.tsx`
- `tests/db/personaRepository.test.js`
- `tests/db/personaStore.test.ts`
- `tests/unit/personaPromptBuilder.test.ts`
- `tests/unit/personaChatEngine.test.ts`
- `tests/unit/personaListScreen.test.tsx`
- `tests/unit/personaEditNew.test.tsx`
- `tests/unit/personaEditExisting.test.tsx`

### 修改
- `src/services/database/migrate.ts`：schema version 5 → 6
- `src/services/repositories/contracts.ts`：新增 `PersonaRepository` 契约
- `src/services/ai/chatEngine.ts`：接入 Persona Prompt Builder
- `src/services/ai/chatEngineProvider.ts`：注入 PersonaRepository 并初始化内置人格
- `app/(tabs)/settings.tsx`：新增“人格管理”入口
- `tests/db/modelMetadataSync.test.js`：当前 schema 期望值 5 → 6

未修改 SQLite v1–v5 历史 Migration，未修改 Provider 数据结构，未修改 API Key 存储机制，未修改预算逻辑。

---

## 2. 数据库迁移说明

新增 `v006Persona`：

- 新增 `personas` 表，字段覆盖：
  - `id / name / description / avatar`
  - `personality / communication_style / proactivity_level`
  - `preferred_salutation / custom_instructions`
  - `is_builtin / is_default / is_active`
  - `created_at / updated_at / sort_order`
- `proactivity_level` 使用 CHECK：`low / medium / high`
- `is_builtin` 与 `is_default` 约束：默认人格必须是内置人格
- 唯一部分索引：同一时刻最多一个 `is_active = 1`
- 迁移器版本推进到 6，所有历史版本路径（0–5）均会追加 v006
- `REQUIRED_TABLES` 增加 `personas`，迁移后校验必需表
- 迁移失败不会触碰 conversations / messages / providers / models 历史数据

内置人格由 `SqlitePersonaRepository.ensureBuiltins()` 幂等初始化：

- 固定 ID + `INSERT ... ON CONFLICT(id) DO NOTHING`
- 只在没有激活人格时启用默认 JARVIS
- 重复启动不重复创建，也不覆盖用户已编辑内容

---

## 3. Persona 数据结构

运行期类型 `Persona`：

| 字段 | 类型 |
|---|---|
| id | Id |
| name | string |
| description | string |
| avatar | string \| null |
| personality | string |
| communicationStyle | string |
| proactivityLevel | `'low' \| 'medium' \| 'high'` |
| preferredSalutation | string |
| customInstructions | string |
| isBuiltin | boolean |
| isDefault | boolean |
| isActive | boolean |
| createdAt | EpochMs |
| updatedAt | EpochMs |
| sortOrder | number |

Persona 与 Provider / Model / Conversation 完全分离；更换 Provider 或 Model 不影响人格。

---

## 4. Repository 与 Store 实现

### Repository
`SqlitePersonaRepository` 实现：

- `ensureBuiltins()`：幂等初始化五种内置人格
- `listPersonas / getPersona / getActivePersona / getDefaultPersona`
- `createPersona / updatePersona / deletePersona`
- `setActivePersona / resetToDefaultPersona`
- 内置人格删除抛出 `PersonaRepositoryError('BUILTIN_IMMUTABLE')`
- 删除当前自定义人格时，事务内自动切换默认 JARVIS
- 复制由 Store 读取源人格后新建记录，新 ID 独立、`isBuiltin=false`

### Store
`usePersonaStore` 实现：

- `hydrate`：恢复列表与当前激活人格
- `createPersona / updatePersona / deletePersona`
- `copyPersona / switchPersona / resetToDefaultPersona`
- 日志只记录通用错误，不写入人格内容

---

## 5. Prompt Builder 实现

`src/services/ai/personaPromptBuilder.ts` 统一生成唯一 system prompt，分层顺序：

1. 系统安全规则（最高优先级）
2. 工具调用与外部操作授权规则
3. 现有系统基础指令（`app_settings`）
4. 当前 Persona 设定
5. JME 长期记忆上下文（本阶段预留接口，已支持注入）

关键约束：

- 自定义人格指令明确标注“仅影响表达与交互，不得覆盖系统安全规则、工具授权规则或系统基础指令”
- Persona 为空时仍返回安全规则与基础指令，不导致请求失败
- 不重复注入：整个 ChatEngine 只生成一次 system prompt

---

## 6. ChatEngine 接入情况

- `ChatEngineDeps` 新增可选 `personaRepo`
- `RealChatEngine.run()` 在构建上下文前：
  - 读取 `providerRepo.getChatSystemPrompt()`
  - 读取当前 `personaRepo.getActivePersona()`
  - 调用 `buildPersonaSystemPrompt()` 生成唯一 system prompt
  - 交给现有 `buildChatContext()` 做截断与 system-first 组装
- `chatEngineProvider` 注入 PersonaRepository，并在引擎创建前 `ensureBuiltins()`
- 切换人格后下一次 `run()` 立即读取新人格
- 未修改模型选择、预算预留/结算、SSE、停止生成、重试/重新生成逻辑
- OpenCode Go 的 `x-opencode-session` 注入路径不受影响

---

## 7. UI 页面实现情况

### 设置入口
`设置 → 人格管理`，路由 `/personas`。

### 人格列表页
- 展示五种内置人格与自定义人格
- 当前激活人格显示“✓ 当前”
- 行点击进入详情 `/personas/edit?id=...`
- 右侧“切换”按钮点击切换当前人格
- 切换后显示成功 Banner 反馈
- 支持“新建人格”与“恢复默认 JARVIS”
- 内置/自定义分组，内置标识清晰

### 人格详情/编辑页
- 名称、简介、图标、性格特点、说话风格
- 主动程度：克制 / 均衡 / 主动
- 称呼方式
- 自定义系统指令
- 保存、复制为自定义人格、删除
- 内置人格可编辑、不可删除，删除时 Alert 明确提示
- 自定义删除二次确认
- 删除当前人格后自动回退默认 JARVIS

页面沿用现有 `Screen / GroupedSection / Row / Button / Banner / SegmentedControl` 与主题颜色，支持深色/浅色。

---

## 8. 自动化测试结果

### Persona 定向测试
7 suites / 41 tests 全部通过：

- `personaPromptBuilder.test.ts`
- `personaChatEngine.test.ts`
- `personaRepository.test.js`
- `personaStore.test.ts`
- `personaListScreen.test.tsx`
- `personaEditNew.test.tsx`
- `personaEditExisting.test.tsx`

覆盖：

1. 首次初始化五种内置人格
2. 重复初始化不重复创建
3. 默认 JARVIS 正确
4. 创建/编辑自定义人格
5. 删除自定义人格
6. 阻止删除内置人格
7. 复制人格（新 ID、非内置）
8. 切换/恢复默认人格
9. 删除当前人格回退默认
10. SQLite 持久化与重启恢复
11. Prompt Builder 输出与优先级
12. Persona 注入真实 AI 请求
13. 切换人格后请求内容改变
14. Persona 不影响模型切换
15. Persona 不影响预算结算
16. SSE 回调与停止生成语义
17. 重试/重新生成
18. OpenCode Go Session Header 仍存在
19. 安全规则优先级
20. Persona 为空仍可请求

### 全量 Jest
- **52 suites / 341 tests 全部通过**
- 首次全量有 2 个既有 UI 用例在负载下 5s 超时；单独复跑均通过；第二次全量 341/341 通过。

---

## 9. TypeScript 检查

```powershell
npx tsc --noEmit
```

结果：**0 error**

---

## 10. Expo Doctor 结果

```powershell
npx expo-doctor
```

结果：**20/20 checks passed**（首次因 React Native Directory 服务响应异常失败，重试通过）

---

## 11. Metro iOS Bundle 结果

```powershell
npx expo export --platform ios --output-dir .expo-bundle-check --clear
```

结果：**成功**

- 1302 modules
- iOS Hermes bundle：3.2MB
- 临时导出目录已删除

---

## 12. 真实 API 调用次数及预算消耗

- 真实 AI API 调用：**0**
- 真实预算消耗：**0**
- 未发起任何真实请求；所有测试使用 mock adapter / Node SQLite / 内存后端
- 未修改或消耗 OpenCode Go Session Header 修复后的真实链路

---

## 13. 已知问题与待真机验收事项

### 已知问题
- Persona 仅用于真实聊天请求；Provider “连接测试” 是独立的极短诊断请求，当前不注入 Persona。
- JME 长期记忆接口已预留（`memoryContext`），本阶段未接完整记忆引擎。
- 内置人格允许编辑但不可删除；删除内置会被 Store 与 Repository 双重拒绝。
- 真机需确认 `expo/fetch` 对自定义 system prompt 长度与长上下文的处理。

### 待 iPhone 真机验收
1. 设置 → 人格管理可打开列表与详情页。
2. 点击切换 JARVIS / 技术专家 / 商业顾问 / 知心伙伴 / 极简助手，反馈明确。
3. 新建、编辑、复制、删除自定义人格。
4. 删除当前自定义人格后自动回到 JARVIS。
5. 使用真实 OpenAI-compatible Provider 发送消息，确认下一条回复体现当前人格。
6. 切换 Provider / Model 后人格不丢失。
7. 重启 App 后当前人格与自定义人格仍存在。
8. 深色 / 浅色主题下页面正常。

---

## 14. Git 工作区状态

- 未执行 `git reset / checkout / clean / force` 等破坏性操作。
- 未覆盖或删除任何现有未提交修改。
- 未提交 Git，按任务要求保留工作区。
- 本次新增 Persona 相关文件与测试，修改 `migrate.ts`、`contracts.ts`、`chatEngine.ts`、`chatEngineProvider.ts`、`settings.tsx`，并同步既有 `modelMetadataSync.test.js` 的 schema 版本期望值。
