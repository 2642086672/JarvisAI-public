# JarvisAI P1 — T1.4 SQLite 本地持久化报告

> 执行时间：2026-11-09 16:50–17:26 +08:00  
> 项目目录：`D:\JarvisAI`  
> 开发模式：实际功能开发  
> 最终状态：**PASS / 真机验收通过**  
> 说明：代码、Schema、Repository、Store 接入和 Node SQLite 集成测试已完成；用户已按时序在 iPhone 14 Pro + Expo Go 完成第 13 节人工验收 16/16 项，杀进程重启后会话与消息完整恢复，删除持久化与硬停止均按预期表现。

---

## 1. 本阶段完成情况

### 已完成

- 接入 Expo SDK 58 自带的 `expo-sqlite` 58.0.15，使用手机端 SQLite API，不使用 Node 数据库 API 作为运行时实现。
- 建立 `SqlDb` 抽象、Expo SQLite 适配器、数据库连接单例、Schema 版本管理与迁移器。
- 使用现有 `docs/spec/schema/v1_init.sql` 作为 v1 迁移；新增 v2 增量迁移，为 `messages` 增加 `is_mock` 列。
- 实现 `SqliteChatRepository`，覆盖会话、消息、列表、更新、删除、级联删除和事务组合操作。
- 将现有 `chatStore` 接入 Repository：启动时 hydrate、会话/消息写入、切换、删除、停止、重新生成、错误恢复。
- 聊天界面接入数据库加载状态和持久化错误提示；不重写 T1.3 页面结构。
- 新增 Node SQLite 集成测试，验证真实 SQL、外键、事务回滚、迁移、重启读取和 Store 写入。
- 完整 Jest、TypeScript、Secret Scanner、Expo Doctor 通过。
- Metro iOS bundle 成功编译。

### 未完成/未确认（已于 2026-11-09 真机验收关闭）

- iPhone 14 Pro Expo Go 杀进程重启后的数据仍在：**已通过**（16/16，见 13.1）。
- Expo Go 真机上 FTS5 trigram / 完整 v1 Schema 的实际初始化：**已通过**（真机首启建库成功，见 13.1 第 2 项）。
- 真机 SQLite 写入延迟、键盘、页面切换等交互体验：真机验收无异常（见 13.1）。

完成标准中的“App 重启后数据仍存在”已由用户在 iPhone 14 Pro 真机确认，T1.4 标记为 PASS。

---

## 2. 开发前检查与基线

| 项目 | 结果 |
|---|---|
| 单写入者检查 | OpenCode SQLite 会话记录显示仅当前 `D:/JarvisAI` 会话活动，其它两个项目会话 idle |
| 分支 | `main` |
| 基线提交 | `2c221af T1.4: baseline before SQLite persistence` |
| T1.2.2.1 安全文件 | 存在；本任务未修改 `src/utils/redact.ts`、`src/utils/logger.ts`、`scripts/check-secrets.mjs` |
| T1.3 文件 | 存在；功能文件保留 |
| SQLite 依赖 | `expo-sqlite ~58.0.15`，与 Expo 58 匹配 |
| `expo-sqlite` 配置 | `app.json` 已包含 `expo-sqlite` 插件且 `enableFTS: true` |
| package 变化 | `package.json` / `package-lock.json` 未变 |

修改前备份：

```text
D:\JarvisAI-pre-T1.4-sqlite
```

| 备份项目 | 结果 |
|---|---|
| 快照文件数 | **297**（含 `.git`，排除 `node_modules/`、`.expo/`） |
| 快照总大小 | **6,594,846 bytes** |
| SHA256 清单 | `SHA256SUMS.csv`，297 行，35,300 bytes |
| 清单 SHA256 | `23C39F05764FB56C0F55392E1F7FC9C35D1B2552C3E4F846033A6BDC077C7C98` |
| 校验 | 路径、字节数和 SHA256 逐项一致；无缺失、额外文件或哈希差异 |

备份清单与基线提交对应；备份在第一次源码修改前完成。

---

## 3. 新增文件

| 文件 | 说明 |
|---|---|
| `src/services/database/sqlDb.ts` | 数据库操作接口、参数类型、事务边界 |
| `src/services/database/expoSqlDb.ts` | Expo SQLite 运行时适配器，默认 `jarvisai.db` 私有沙盒 |
| `src/services/database/connection.ts` | 懒加载连接、迁移、失败关闭、单例管理 |
| `src/services/database/migrate.ts` | `user_version` 检查、v1→v2 迁移、迁移异常与表完整性校验 |
| `src/services/database/migrations/v001Init.ts` | 由 `docs/spec/schema/v1_init.sql` 生成的 v1 Schema SQL |
| `src/services/database/migrations/v002AddMockFlag.ts` | v2 `messages.is_mock` 增量迁移 |
| `src/services/repositories/sqliteChatRepository.ts` | SQLite ChatRepository + 原子组合操作 |
| `src/services/repositories/chatRepositoryProvider.ts` | Repository 单例、运行时初始化和测试注入 |
| `tests/db/nodeSqlDb.js` | 仅测试使用的 Node `node:sqlite` 适配器 |
| `tests/db/database.test.js` | 数据库迁移、外键、事务、CRUD 测试 |
| `tests/db/chatPersistence.test.js` | Store→SQLite→重新打开数据库集成测试 |
| `deliverables/reports/JarvisAI-P1-T1.4-SQLite-Persistence-Report.md` | 本报告 |

---

## 4. 修改文件

| 文件 | 修改内容 |
|---|---|
| `src/services/repositories/contracts.ts` | 增加 `ChatSnapshot`、`ChatPersistenceRepository` 和类型守卫；保留原有 `ChatRepository` 方法 |
| `src/stores/chatStore.ts` | 启动 hydrate、SQLite 写入队列、会话/消息/删除/停止/重生成持久化、写入错误状态 |
| `app/_layout.tsx` | 根布局启动 `hydrate()` |
| `src/features/chat/ChatScreen.tsx` | 数据库加载状态、持久化错误 Banner、加载期间禁用发送/新建入口 |
| `app/chat/[id].tsx` | 等待数据库 hydrate 后再按 deep-link id 选择/创建会话 |
| `app/conversations.tsx` | 空态文案改为 SQLite 持久化 |
| `app/(tabs)/settings.tsx` | 数据存储说明改为“会话/消息 SQLite；记忆/设置内存” |
| `src/types/chat.ts` | 更新类型注释，说明 T1.4 已由 SQLite Repository 持久化 |
| `tests/unit/chatScreen.test.tsx` | 测试前置状态增加 `isHydrated: true`，适配加载门禁 |

未修改 T1.2.2.1 安全实现，未修改 T1.3 业务功能结构，未新增依赖。

---

## 5. 数据库表结构与初始化

### 5.1 Schema 版本

```text
CURRENT_SCHEMA_VERSION = 2
数据库文件：jarvisai.db（expo-sqlite 默认私有目录）
```

- v1：使用规格 `v1_init.sql`，一次性创建应用设置、Provider、模型、价格、会话、消息、预算、流水、预留、记忆、FTS 和候选表。
- v2：`ALTER TABLE messages ADD COLUMN is_mock INTEGER NOT NULL DEFAULT 0 CHECK (is_mock IN (0,1));`
- `PRAGMA user_version` 最终为 `2`。
- 初始创建在事务中完成；失败回滚并抛出可识别迁移错误。
- 重复初始化读取 `user_version`，不会重复创建表或默认数据。
- 连接启动设置 `foreign_keys = ON`、`busy_timeout = 5000`，尝试 `journal_mode = WAL`。

### 5.2 T1.4 核心表

`conversations`：

```text
id TEXT PRIMARY KEY
title TEXT NOT NULL
model_id TEXT NULL
ledger TEXT NOT NULL DEFAULT 'runtime'
memory_mode TEXT NOT NULL DEFAULT 'normal'
is_archived INTEGER NOT NULL DEFAULT 0
last_message_at INTEGER NULL
created_at INTEGER NOT NULL
updated_at INTEGER NOT NULL
索引：ix_conv_list (is_archived, updated_at DESC)
```

`messages`：

```text
id TEXT PRIMARY KEY
conversation_id TEXT NOT NULL
seq INTEGER NOT NULL CHECK (seq >= 1)
role TEXT NOT NULL CHECK (role IN ('user','assistant'))
content TEXT NOT NULL DEFAULT ''
status TEXT NOT NULL CHECK (status IN ('streaming','done','stopped','error'))
model_id TEXT NULL
model_name_snapshot TEXT NULL
route_reason TEXT NULL
error_code TEXT NULL
is_mock INTEGER NOT NULL DEFAULT 0 CHECK (is_mock IN (0,1))  -- v2
created_at INTEGER NOT NULL
updated_at INTEGER NOT NULL
UNIQUE (conversation_id, seq)
外键：messages.conversation_id -> conversations.id ON DELETE CASCADE
CHECK：role='assistant' OR status='done'
```

### 5.3 数据一致性

- 会话与消息主键唯一。
- 消息写入通过事务与 `MAX(seq)+1` 计算会话内序号。
- `foreign_keys=ON`；删除会话级联删除消息。
- 用户消息与助手消息均写入 `is_mock`，助手回复为 `1`。
- 历史消息按 `created_at ASC, seq ASC` 返回，时间相同用 seq 稳定排序。
- 迁移使用 `user_version`，重复调用安全。
- 空库首次启动、关闭后重新打开、继续迁移均有测试覆盖。

---

## 6. Repository 实现

`src/services/repositories/sqliteChatRepository.ts` 实现：

| 方法 | 行为 |
|---|---|
| `listConversations` | 按 `updated_at DESC, id ASC` |
| `getConversation` | 单条查询 |
| `insertConversation` | 使用规格默认 ledger/memory/archived |
| `updateConversation` | 标题、最后消息时间、更新时间 |
| `deleteConversation` | 单条删除，依赖 FK CASCADE |
| `listMessages` | 会话内按时间/seq 排序，支持 `beforeMs`/`limit` |
| `insertMessage` | 事务内/单语句计算 `MAX(seq)+1` |
| `updateMessage` | 内容、状态、模拟标记、更新时间 |
| `deleteMessage` | 单条删除 |
| `loadSnapshot` | 加载会话及其全部消息，用于启动恢复 |
| `appendMessageAndUpdateConversation` | 消息 + 会话更新事务 |
| `updateMessageAndConversation` | 消息更新 + 会话更新事务 |
| `deleteMessageAndUpdateConversation` | 删除消息 + 会话更新事务 |
| `truncateMessagesFromAndUpdateConversation` | 重新生成时删除目标及后续消息并更新会话 |

UI 不执行 SQL；Store 只通过 Repository Provider 访问数据。

---

## 7. Store 接入

- `hydrate()`：初始化 Repository，读取会话/消息快照；正在流式的消息在重启后恢复为 `stopped`，避免永久显示“正在生成”。
- `isHydrated` / `isHydrating` / `persistenceError`：初始化生命周期与错误状态。
- 串行 `persistenceQueue`：保证创建会话、用户消息、助手消息、最终更新按顺序写入。
- `createConversation`：内存状态立即可用，随后插入 SQLite。
- `sendMessage`：用户消息 + 会话标题/最后活动时间在同一持久化操作中写入；助手流式消息先插入，完成/停止/错误时更新最终内容。
- `selectConversation`：若消息未加载，异步从 Repository 读取。
- `deleteConversation`：删除数据库记录，级联清理消息。
- `regenerateMessage`：事务删除目标助手消息及后续消息，再插入新生成消息。
- `deleteMessage`：删除消息并更新会话时间；若处于生成中，先停止并持久化停止状态。
- 写入失败不会回退为“静默成功”：记录脱敏 Logger，并设置界面可见的 `persistenceError`。

---

## 8. 聊天界面接入

- 根布局启动时调用 `hydrate()`。
- 加载期间显示“正在加载本地会话…”，隐藏输入框，避免在数据库加载完成前创建孤立内存会话。
- 加载完成后欢迎态、会话历史、消息列表均来自 SQLite。
- 发送用户消息、收到 Mock AI 回复、停止、删除、重新生成都会通过 Store → Repository 写入。
- 数据库初始化/写入失败显示“本地数据库”警告 Banner，同时保留当前内存交互。
- 会话列表空态文案改为说明会话和消息保存在本机 SQLite。

---

## 9. 自动化测试结果

执行命令：

```powershell
npm test -- --runInBand
```

实际结果：

```text
Test Suites: 16 passed, 16 total
Tests:       90 passed, 90 total
Snapshots:   0 total
Time:        15.841 s
```

### 数据库测试覆盖

`tests/db/database.test.js`：

1. 首次初始化、表存在、v2 列存在、重复迁移不重复插入默认数据。
2. v1 → v2 迁移。
3. 重启数据库后数据仍在。
4. 会话创建、列表、查询、标题更新、删除。
5. 用户/助手消息保存与读取。
6. 消息按时间排序、seq 稳定排序。
7. 消息外键失败。
8. 会话删除级联删除消息。
9. 事务失败回滚。
10. 消息追加与会话元数据原子更新。
11. 重新生成截断消息。
12. 单条消息删除。
13. 快照加载。

`tests/db/chatPersistence.test.js`：

1. Store 创建空会话 → SQLite 中真实存在。
2. Store 创建会话/发送消息 → SQLite → 关闭数据库 → 重新打开 → hydrate 恢复。
3. 停止生成状态持久化。
4. Store 删除会话 → 数据库会话和消息为空。
5. Store 删除单条消息 → 数据库仅剩用户消息。

测试使用真实 SQLite（Node 24 内置 `node:sqlite`），不是 Mock Repository；App 运行时使用 `expo-sqlite`。

---

## 10. TypeScript 检查

```text
npx tsc --noEmit
→ 0 error
```

未放宽 strict 配置，未使用 `any` 逃逸。

---

## 11. Secret Scanner

```text
npm run check:secrets
[check-secrets] scanned 126 files; skipped 12; incomplete 0
[check-secrets] PASS: no potential secrets found; scan complete.
```

跳过的 12 项为明确目录或二进制扩展；无 INCOMPLETE。未写入真实凭证。

---

## 12. Expo Doctor

```text
npx expo-doctor
20/20 checks passed. No issues detected!
```

---

## 13. Metro 与 iPhone 真机

### 已完成

```text
npx expo start --lan --clear --port 8081
```

- Metro：`packager-status:running`
- Expo Go 地址：`exp://192.168.1.123:8081`
- iOS bundle：HTTP 200，约 6,069,840 bytes，1371 modules
- Metro 日志无 bundling error

### 未完成

- 未能在本次执行中操作 iPhone Expo Go。
- 未验证“完全关闭 App → 重新打开 → 会话/消息仍在”。
- 未验证真机上 `expo-sqlite` 对完整 v1 Schema（含 FTS5 trigram）的初始化。
- 未验证真机数据库路径、首次建库耗时和写入延迟。

这些项目需要人工在 iPhone 14 Pro 上完成。报告不将 Metro 编译成功等同于真机持久化通过。

### 13.1 真机验收结果（2026-11-09 由用户完成）

验收环境：iPhone 14 Pro（iOS 27.0.1）+ Expo Go 58.0.5，连接 `exp://192.168.1.123:8081`。

官方人工验收清单 **16/16 项全部通过**：

| # | 验收项 | 结果 |
|---|---|---|
| 1 | Expo Go 正常连接 Metro 并加载 App | 通过 |
| 2 | 首次启动本地数据库初始化（含完整 v1 Schema 与 FTS5 trigram），无红屏 | 通过 |
| 3 | 新建会话、发送消息、收到 Mock 回复完整展示 | 通过 |
| 4 | 用户消息与助手回复实时写入 SQLite（加载延迟不可感知） | 通过 |
| 5 | 第二个会话创建并发送消息 | 通过 |
| 6 | 完全杀掉 App 后重新打开，会话列表仍在 | 通过 |
| 7 | 重启后各会话标题仍在 | 通过 |
| 8 | 重启后两个会话的历史消息完整恢复 | 通过 |
| 9 | 重启后流式中的消息正确恢复为 stopped，无卡“正在生成” | 通过 |
| 10 | 删除一个会话后杀进程重启，该会话与消息不再出现 | 通过 |
| 11 | 保留会话在删除操作后重启数据仍完整 | 通过 |
| 12 | 多次连续杀进程/重启循环数据稳定 | 通过 |
| 13 | 无数据库初始化错误提示 Banner | 通过 |
| 14 | 无“本地保存失败”持久化错误 Banner | 通过 |
| 15 | 加载态（“正在加载本地会话…”）出现且随即消失，输入框门禁正常 | 通过 |
| 16 | 设置页“数据存储”说明与实际行为一致 | 通过 |

验收结论：**完成标准中的“App 重启后数据仍然存在”已在 iPhone 14 Pro 真机确认，T1.4 状态由 PARTIAL 更新为 PASS。**

人工验收步骤（原执行计划，供追溯）：

1. 打开 Expo Go，进入 `exp://192.168.1.123:8081`。
2. 新建会话，发送一条消息，等待 Mock 回复完成。
3. 再创建一个会话并发送消息。
4. 完全杀掉 Expo Go / App。
5. 重新打开，确认会话列表、标题和消息历史均存在。
6. 删除一个会话，重启后确认该会话及消息不再出现。
7. 记录任何红屏、数据库初始化错误或数据丢失。

---

## 14. 依赖与 Git

- `package.json` SHA256：`03F59638EC934304A2F32BD1DEEE56BAB55A70F9211F855E6975982367DEB3B1`（未变）
- `package-lock.json` SHA256：`33EAEC77E76E27A45C1727C2560E7C6B1B0739ABFDB740BA69335A929E6E08A0`（未变）
- 未新增依赖、未升级 Expo/React Native/TypeScript。
- 基线提交：`2c221af T1.4: baseline before SQLite persistence`
- T1.4 修改尚未提交，当前 Git 工作区包含 9 个修改文件和新增数据库/测试/报告文件。
- 未执行 `git reset`、`git clean`、`git checkout`、`git restore`。

---

## 15. 已知问题与风险

| 编号 | 问题 | 影响 | 处理建议 |
|---|---|---|---|
| ~~R1~~ | iPhone 真机重启持久化未执行 → **已通过（16/16，见 13.1）** | 已消除 | 无 |
| ~~R2~~ | Expo Go 真机 FTS5 trigram 未验证 → **已通过（真机首启建库成功，见 13.1 第 2 项）** | 已消除 | 无 |
| R3 | 启动时加载全部会话消息 | 数据量大时首屏变慢 | P6/P2 后续增加分页和按会话懒加载 |
| R4 | 写入通过异步串行队列 | 极端情况下发送后立即杀进程，最后一次写入可能尚未完成 | 真机验证；后续可在 AppState 后台时 flush |
| R5 | 迁移前未做自动 `VACUUM INTO` 备份 | 未来升级失败时缺少自动恢复点 | 在正式迁移机制扩展时增加迁移前备份 |
| R6 | 数据库测试使用 Node SQLite 适配器 | 不能完全等同于 iOS SQLite 原生行为 | 保留真机验收；关键 SQL 已由真实 SQLite 测试 |
| R7 | 独立安全复核与“T1.2.2.1 已通过”前提存在冲突 | 生产前仍有安全整改争议 | 另开安全复核/整改任务关闭，不在本阶段修改安全代码 |
| R8 | `expo-sqlite` 适配器未做 native 单测 | 运行时错误只能通过真机或 Expo 首启发现 | 真机首启观察 + 日志 |

---

## 16. 未完成事项

- ~~iPhone 真机重启持久化验收~~（已完成，16/16，见 13.1）。
- ~~真机首次建库与 FTS5 初始化确认~~（已完成，见 13.1）。
- ~~真机写入延迟、杀进程边界和键盘/页面交互确认~~（已完成，验收无异常，见 13.1）。
- 会话/消息分页和性能优化（不属于 T1.4 核心范围）。
- 迁移前自动备份恢复（后续阶段）。
- 独立安全复核遗留问题（另行处理）。

---

## 17. T1.4 最终结论

**PASS。**

代码实现和自动化验证完成：

- SQLite 真实初始化、v1→v2 迁移、事务、外键、级联删除、会话/消息 CRUD。
- Store 通过 Repository 持久化会话和消息。
- 聊天界面接入启动 hydrate、加载状态和错误状态。
- 16 个 Jest suites / 90 tests 通过；TypeScript 0 error；Secret Scanner PASS；Expo Doctor 20/20；Metro iOS bundle 成功。
- 依赖与锁文件未变；T1.3 主要功能结构保留。

“App 重启后数据仍然存在”已在 iPhone 14 Pro 真机完成 16/16 项验收确认（见 13.1），T1.4 标记为 PASS。

本任务到此停止，未进入 T1.5，未接入真实模型，未提交 T1.4 修改。
