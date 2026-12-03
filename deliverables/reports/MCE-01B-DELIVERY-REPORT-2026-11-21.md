# MCE-01B 交付报告（会话项目绑定 + 对话后 Capture 闭环）

- 任务编号：MCE-01B
- 仓库：`D:\JarvisAI`，分支 `main`
- 基线提交：`77f41ac`
- 交付提交：`24fe3c7`（后端）、`c928df8`（前端）
- 报告日期：2026-11-21
- 状态：**代码、门禁、提交、推送均已完成；远端已通过 GitHub 网页核对为 `c928df8`；真机手测待用户执行。**

---

## 1. 目标与结论

在 MCE-01A 底座上补齐三件事：

1. iOS 端「会话 ↔ 项目」可视化绑定、切换、解绑，并持久化到本地 SQLite。
2. 带项目作用域的对话后 Capture：产出的候选进入待审，经用户审批后才进入权威记忆。
3. 聊天召回按会话项目过滤，且保持 B-1 fail-closed（绑定项目时绝不回退到通用或其他项目记忆）与聊天 fail-open。

结论：三项均已实现，并通过后端全量、P0-03A 门禁、前端类型检查、前端全量 Jest。独立只读审查 P0 = 0、P1 = 0。

---

## 2. 提交清单

| 提交 | 范围 | 说明 |
|---|---|---|
| `24fe3c7` | `jme/`，14 个文件 | `feat(mce,jkg)`：项目索引接口、auto-remember 的 `project_id` 透传、审批后 metadata 保留、JKG `edges_invalidated` 去重 |
| `c928df8` | `src/`、`tests/`，23 个文件 | `feat(mce)`：v007 迁移、项目绑定 UI、召回标注、Capture 待审提示条、前端单测 |

未纳入提交的既有未提交项（任务书红线 4）：

- `deliverables/reports/JARVISAI-PROJECT-STRUCTURE-REPORT-2026-11-20.md`（已修改）
- `.opencode/`
- `docs/04-开发记录/STAGE2-PROD-LANDING-01/`

本报告文件本身为新增未提交文件，按规则 #5 不自动提交。

---

## 3. 后端实现（`jme/`）

| 项 | 文件 | 说明 |
|---|---|---|
| 项目列表只读接口 | `app/api/routes/mce.py`，`app/mce/projects.py`（新） | `GET /api/v1/mce/projects`，来源为 ACTIVE 权威记忆的 `project_id` 元数据加 ACTIVE JKG `PROJECT` 节点；排除 DELETED / ARCHIVED / MERGED 记忆及 INVALID 节点；分页默认 20，上限 100；零 DDL、零反向写入 |
| 项目归一化 | `app/core/project_scope.py`（新），`app/mce/models.py` | 唯一的 `project_id` 归一化实现，MCE 原实现平移，行为不变 |
| auto-remember 透传 | `app/schemas/extraction.py`，`app/api/routes/extraction.py`，`app/services/auto_memory.py` | 可选 `project_id`；缺省时既有路径逐字不变；非空时新增与更新都只建候选，返回 `PENDING_REVIEW` / `candidate_pending_review`，零权威写入 |
| 审批保留项目声明 | `app/services/approval_service.py` | 此前审批建记忆时 metadata 被整体丢弃，是「审批后 project_id 丢失」的根因；现在只放行 `project_id` 与 `project_name`，其余候选 metadata 不进入权威行 |
| JKG 去重 | `app/jkg/service.py` | `reconcile_stale_nodes` 的 `edges_invalidated` 按 `edge_id` 保序去重，与实际失效唯一边数一致 |

新增后端单测：

- `tests/test_mce_projects.py`：15 例（路由与服务层）
- `tests/test_mce_project_capture.py`：8 例（auto-remember → 候选 → 审批 → 权威记忆 → JKG → MCE 全链路）
- `tests/test_jkg_stale_nodes.py`：+1 例（去重回归）

---

## 4. 前端实现（`src/`、`tests/`）

| 项 | 文件 | 说明 |
|---|---|---|
| v007 迁移 | `src/services/database/migrations/v007ConversationProject.ts`（新），`migrate.ts` | `conversations` 增加可空 `project_id`、`project_name`；按列 `PRAGMA table_info` 探测，幂等；覆盖「版本号已到 7 但列缺失」的半写数据库 |
| 持久化 | `sqliteChatRepository.ts`，`types/chat.ts` | 读写与空值归一：null / 空串 / 纯空白统一为通用模式 |
| 绑定、切换、解绑 | `stores/chatStore.ts` | `setConversationProject` / `clearConversationProject` / `clearCaptureNotice`；持久化串行队列 |
| 项目目录 | `hooks/useProjectDirectory.ts`（新） | 状态 `idle / loading / ready / offline`；序列号防串味 |
| 顶部胶囊与选择面板 | `components/chat/ProjectScopeBar.tsx`、`ProjectPickerSheet.tsx`（新） | 列表含记忆数；可手动输入；可取消关联；后端不可达时降级为手动输入或解绑 |
| 召回透传与标注 | `services/ai/chatEngine.ts`，`services/jme/memoryRetrievalService.ts`，`components/chat/MemoryUsageSheet.tsx` | 绑定项目时 `projectId` 透传，fail-closed；用量面板标注「项目上下文 · 项目名」或「通用记忆」 |
| Capture 提示条 | `components/chat/CaptureNoticeBar.tsx`（新），`features/chat/ChatScreen.tsx` | 产出 ≥1 条待审候选时显示「捕获到 N 条项目候选记忆 · 去审核」，跳转 `/jme`；不自动批准、不直写 |
| 客户端 | `services/jme/jmeClient.ts` | 503 + `code=mce_disabled` 精确识别；422 与超时映射为可识别错误；`listProjects`；`autoRemember` 可选 `project_id` |

新增前端单测：`tests/db/conversationProjectBinding.test.js`（7）、`tests/unit/jmeClientProjects.test.ts`（7）、`tests/unit/chatStoreProject.test.ts`（9）、`tests/unit/useProjectDirectory.test.ts`（4）、`tests/unit/projectPicker.test.tsx`（6）、`tests/unit/captureNotice.test.tsx`（5）。

既有单测变更：

- `tests/db/modelMetadataSync.test.js`：`CURRENT_SCHEMA_VERSION` 从 6 改为 7（v007 契约要求）。
- `tests/unit/mceClient.test.ts`：`503 mce_disabled` 的断言从 `code: 'server'` 改为 `code: 'mce_disabled'`（见第 6 节第 2 条）。

---

## 5. 门禁结果（串行实跑）

| 门禁 | 命令 | 结果 |
|---|---|---|
| 后端全量 + P0-03A | `$env:FASTEMBED_CACHE_PATH="D:\JarvisAI\jme\data\models"; .\.venv\Scripts\python.exe -m pytest -q`（在 `jme/` 下） | `2497 passed, 0 failed, 0 skipped`；`[P0-03A GATE RESULT] collected=67 executed=67 passed=67 failed=0 skipped=0 collect_only=False` |
| 前端类型检查 | `npx tsc --noEmit` | exit 0，0 错误 |
| 前端全量单测 | `npx jest --runInBand` | `Test Suites: 1 skipped, 95 passed`；`Tests: 4 skipped, 930 passed, 0 failed`；exit 0 |

说明：

- 后端 0 skipped 满足任务书要求。
- 前端 4 个 skip 为仓库既有基线（规则 #72 记录的 886 passed / 4 skipped 同类），不是本次新增。
- 第一轮 Jest 出现 1 个失败（`mceClient.test.ts`），属于第 6 节第 2 条所述的有意契约变更，已更新断言后重跑通过。

---

## 6. 决策与偏离（需要你知道）

1. **执行方式**：任务书要求 1 主 + 3 子节点并行，与项目规则 #71（JarvisAI 任务最多 1 个智能体）冲突。你明确选择按任务书派发，我据此执行。规则 #71 在项目记忆中仍然有效，后续若要沿用多子节点，需要你再次确认。
2. **`mceClient.test.ts` 断言变更**：旧 MCE-01A 用例把 `503 mce_disabled` 归为通用 `server` 错误。新契约要求前端按 `mce_disabled` 精确降级，两者不能在同一个 `statusToError` 中同时成立。通用路径与项目路径对该错误的处理仍然都是降级或 fail-closed，功能无变化。
3. **非空 `project_id` 的 capture 只产出待审候选**：符合任务书红线 2（候选必须经用户审批，严禁直写 `memory_records`）。前端据此新增 `PENDING_REVIEW` 状态。
4. **项目作用域下的一句话更新改为待审候选**：不再 supersede 旧记忆。批准后新旧两条可能同时 ACTIVE（见第 7 节 P2-2）。这是契约未规定的分支，我选择了更保守的行为。
5. **项目归属判定**：列表除 `metadata.project_id/projectId/project` 外，还识别 `project:<id>` 标签及内容前 2000 字符中的 `[project:<id>]` 标记，保证「能被 `/mce/resolve` 命中的项目必须出现在列表中」。
6. **行尾修复**：子节点产出中，`approval_service.py`、`migrate.ts`、`modelMetadataSync.test.js` 变成了 LF，部分文件为混合行尾。已统一回 CRLF，与 HEAD 一致（规则 #39）。`git diff --check`（`core.whitespace=cr-at-eol`）退出码 0。
7. **前端子节点凭据**：LongCat 通道首次派发报「无效的AppId」，你修复凭据后，使用 LongCat-2.5 重新派发，同一会话继续完成。

---

## 7. 独立只读审查（Qwen4 Max，medium）

- 范围：只读，未修改仓库；探针在项目外临时库运行，完成后删除。
- 探针：后端 19 场景全部通过（G-1 三情形、MCE 端到端、门禁、JKG 去重、零写入零 DDL、kill switch）；前端独立探针 15 例全部通过。
- 九个裁决点全部成立：零直写；路由一致；无异步串味；解绑回退干净；B-1 fail-closed 与聊天 fail-open；凭据拦截多层生效；approved_protection 无绕过；v007 幂等且可从半写状态恢复；JKG 去重正确。
- 结论：**P0 = 0，P1 = 0**，可进入 Phase 2。

已在本次收口中修复的 P2：

- 测试 docstring 中错误的 auto-remember 路径（`/extraction/...` 改为 `/memories/...`）。
- `jmeClient.ts` 与 `memoryRetrievalService.ts` 中描述旧语义（「必须回退」）的过时注释，已改为区分通用路径与项目路径。
- 未修复：`jmeClientProjects.test.ts` 中 mock 使用顶层 `total`，与真实服务端 `meta.total` 不一致，见第 8 节 P2-11。

---

## 8. 未关闭的事项（后续排期）

| 编号 | 事项 | 位置 | 影响 |
|---|---|---|---|
| P2-1 | held 候选仍写审计标签 `app_decision_reported="AUTO_WRITE_ELIGIBLE"` | `jme/app/services/auto_memory.py:368` | 候选列表展示误导性标签；需先确认该字段的消费方 |
| P2-2 | 项目作用域一句话更新批准后，新旧两条可能同时 ACTIVE | `approval_service.py`（建新行，不 supersede） | MCE 可能同时注入新旧事实；与既有 CONFLICT 语义一致，非回归，建议批准即 supersede |
| P2-3 | 提取路径（`/extract`）不感知项目 | `chatStore.ts` 的 `scheduleMemoryExtraction`，`engine.py` | 仅在用户开启自动提取时，同一事实可能产生通用与项目两条候选；默认关闭 |
| P2-4 | 项目目录只拉第 1 页（50 条），无翻页 | `useProjectDirectory.ts` | 项目数超过 50 时列表截断，手动输入仍可用 |
| P2-5 | 手动输入项目标识无客户端校验 | `ProjectPickerSheet.tsx` | 非法 id 绑定后 capture 422 静默降级，无明确反馈 |
| P2-6 | 扫描上限 50,000 条记忆、2,000 个 PROJECT 节点，超限静默少计 | `projects.py` | 个人库量级远低于此；契约无 `truncated` 字段 |
| P2-7 | `projectPicker.test.tsx` 首用例冷启动偶发 5s 超时 | 测试文件 | 单独运行通过，属负载抖动 |
| P2-8 | `test_jkg_stale_nodes.py` 末尾缺换行 | 测试文件 | 仅格式 |
| P2-9 | 422 校验错误仍为 FastAPI 默认 `{"detail": ...}`，数组形态文案不精确 | 既有行为 | 功能上 fail-closed，文案待优化 |
| P2-10 | `ChatScreen` 挂载即拉取项目目录，即使用户从不打开选择面板 | `ChatScreen.tsx` | 多一次网络调用，离线降级正确 |
| P2-11 | `jmeClientProjects.test.ts` mock 使用顶层 `total`，真实信封为 `meta.total`；测试因 `?? items.length` 回退碰巧通过 | `tests/unit/jmeClientProjects.test.ts` | 测试未覆盖真实信封解析 |

---

## 9. 远端核对

- `git push origin main` 返回：`77f41ac..c928df8  main -> main`。
- 之后 `git ls-remote` 多次因网络失败（`Connection was reset` / `Failed to connect`）。
- 网络恢复后，GitHub 网页 `main` 的最新提交为 `c928df8 feat(mce): bind chat conversations to projects with capture notice`，`jme/`、`src/`、`tests/` 的最近提交与两个交付提交一致。
- 本地 HEAD：`c928df857c3c7f9a0ca9a6b1eba037b2590c1ae7`。
- 依据是网页截图与推送输出；`ls-remote` 在网络恢复后仍失败，未取得命令行输出。

---

## 10. 真机手测清单（iOS，待用户执行）

1. 在会话中绑定一个项目，确认顶部出现项目胶囊。
2. 新开会话并发送消息，确认能召回该项目的记忆，且用量面板显示「项目上下文 · 项目名」。
3. 切换项目、再解绑项目，确认回到通用模式，召回标注变为「通用记忆」。
4. 发送一句包含事实的消息，等待「捕获到 N 条项目候选记忆 · 去审核」提示，点击后跳转 `/jme` 候选审批区，确认没有被自动批准。
5. 断开网络后，在绑定项目的会话中发送消息，确认聊天正常返回，且不会召回通用记忆（fail-closed）。

---

## 11. 附：安全与洁净核对

- `jme\data\jme.db` SHA-256 门禁前后一致：`0354CE4DD5C7EC7BC001755F9C2F999CBDF9E794B4D3C009212343B59CF8F73A`。
- 本任务未执行任何 DDL（v007 为前端 SQLite，后端 Schema v6 未改动）。
- `git diff --check`（`core.whitespace=cr-at-eol`）退出码 0。
- 提交前凭据形态扫描（`git diff -G` 置于 `--` 之前）无命中；新增文件的 grep 无命中。
- 未启动 8777 服务，未读写生产库，未执行 force push、reset、clean 或自动部署。
