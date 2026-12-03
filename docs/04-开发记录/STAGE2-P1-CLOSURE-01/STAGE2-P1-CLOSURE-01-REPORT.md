# STAGE2-P1-CLOSURE-01 · 第二阶段审计 P1 清零收口报告

- 任务编号：STAGE2-P1-CLOSURE-01
- 日期：2026-11-22
- 仓库：`D:\JarvisAI`，分支 `main`
- 起始基线：`809f62d0f56590d0299e44215fd35ff946f97a99`
- 完成基线：`d941da8dad8b914c8378104a70cd6b5ec685f647`（已推送 `origin/main`）
- 依据文档：`deliverables/reports/JARVIS-QWEN4MAX-INCREMENTAL-AUDIT-2026-11-22.md`
- 负责人裁定：**P1-03 采用方案 A** —— 保留后端 `/nodes` 默认全量契约不变，iOS 前端 JKG 面板默认传 `status=ACTIVE`
- 执行方式：单代理串行（遵循用户设定的 1 智能体上限）

---

## 0. 结论

**5 项修复全部完成并验证通过，2 个原子提交已推送。**

| 项 | 状态 | 验证方式 |
|---|---|---|
| P1-01 软失效 offset 翻页 | **CLOSED** | 4 个新增回归（服务层 + HTTP 层 + 负例 + dry_run 零写） |
| P1-02 非对称措辞数值更正漏判 | **CLOSED** | 2 个新增回归 + 10 例独立纯函数实测 |
| P1-03 面板默认 ACTIVE（方案 A） | **CLOSED** | 6 个新增前端回归（store 3 + client 3） |
| P2-01 边截断假阳性保护 | **CLOSED** | 1 个新增回归（含正向对照） |
| P2-02 更新标记词表补齐 | **CLOSED** | 1 个新增回归 + 5 个标记独立实测 |

后端全量 **2473 passed / 0 failed / 0 skipped**，P0-03A 门禁 **67/67**（`collect_only=False`、`filters=none`）；前端 `tsc` **0 错误**、Jest **892 passed / 0 failed / 4 skipped**。

---

## 1. 红线遵守声明

| 红线 | 遵守情况 | 证据 |
|---|---|---|
| 最小范围收口 | 遵守 | 两次提交合计恰好 11 个文件，全部对应任务书列出的 5 项；无无关重构、无功能扩张 |
| 严禁 DDL / 改 `jme/app/database/` | 遵守 | `git diff --name-only 809f62d HEAD` 中不含 `jme/app/database/` 任何文件；无新增 `CREATE/ALTER/DROP TABLE` |
| 严禁读写生产库 | 遵守 | `jme\data\jme.db` SHA-256 任务前后一致：`352964C7FA3E4EF0E71F5FE4FC94FB2810C1742B0A02AE40C9D005D8EF2EDC55` |
| 严禁启动/重启 8777 | 遵守 | 全程未启动、未访问；任务开始时该端口即未监听 |
| 严禁触发模型下载 | 遵守 | `FASTEMBED_CACHE_PATH` 指向既有缓存；`jme/data/models` 清单与字节数未变 |
| 工作区洁净提交 | 遵守 | 先于本任务存在的 `JARVISAI-PROJECT-STRUCTURE-REPORT-2026-11-20.md`（M）、`.opencode/`（??）、上一任务审计报告（??）**均未纳入 add/commit** |
| 门禁不妥协 | 遵守 | 未使用任何 `-k/-m/--ignore/--noconftest` 过滤；未放宽任何 Jest 超时；未跳过任何用例；未用 mock 绕过拦截层 |
| 前端单独跑 | 遵守 | `tsc` 与 Jest 均在无并发负载下单独执行（详见 §5 关于抖动的如实披露） |

---

## 2. 提交记录

| 提交 | 标题 | 规模 |
|---|---|---|
| `30eaef0` | `fix(jkg,jea): close STAGE2-P1-CLOSURE-01 backend P1/P2 audit items` | 6 文件 +275 / -15 |
| `d941da8` | `fix(jkg): default the JKG panel node list to status=ACTIVE` | 5 文件 +97 / -4 |

推送结果：`809f62d..d941da8  main -> main`；`git rev-parse HEAD` 与 `git rev-parse origin/main` 均为 `d941da8dad8b914c8378104a70cd6b5ec685f647`。

提交前检查：
- 凭据形扫描（选项置于 `--` 之前）：`git diff -G'(sk-[A-Za-z0-9]{8,}|AKIA[0-9A-Z]{12,}|-----BEGIN|api[_-]?key\s*[:=]|password\s*[:=]|secret\s*[:=])' --stat -- <11 文件>` → **空**
- `git diff --check` → **空**（无行尾空白错误）
- 逐文件 diff 人工复核 → 无误删、无夹带其他任务改动、无游离配置
- 行尾：6 个后端文件原为纯 CRLF，编辑后恢复为**纯 CRLF**（`LF=0`）；前端文件原本即混合行尾，`core.autocrlf=true` 在提交时归一，diff 无 EOL 噪声

---

## 3. 逐项修复详情

### 3.1 P1-01 · `reconcile_stale_nodes` 支持 offset 翻页并暴露 next_offset

**根因**（审计探针 S5 实证）：扫描窗口恒为 `repo.list_nodes(status="ACTIVE", limit=limit, offset=0)` 的**第一页**，方法与路由都不暴露 offset。当首页节点全部 `still_produced`（健康稳态，保持 ACTIVE）时，后续每次调用重扫同一页，位置在 `limit` 之后的陈旧节点**永远不被评估**；`limit` 上限 1000，故 ACTIVE 节点 >1000 且前 1000 健康时其后陈旧节点用任何参数组合都不可达。审计实测：3 健康节点先建 + 1 陈旧节点后建，`limit=3` 连续 3 次调用均 `nodes_invalidated=[]`、`truncated=true`。

**修改**：

| 位置 | 内容 |
|---|---|
| `jme/app/jkg/service.py:621` | 方法签名新增 `offset: int = 0` |
| `jme/app/jkg/service.py:662-665` | 校验 `offset` 为 int 且 `>= 0`，否则抛 `ValidationError`（422） |
| `jme/app/jkg/service.py:670-672` | 透传 `repo.list_nodes(status="ACTIVE", limit=limit, offset=offset)` |
| `jme/app/jkg/service.py:757` | `has_more = int(total) > int(offset) + scanned`（修正原 `truncated` 未计 offset 的口径） |
| `jme/app/jkg/service.py:766` | 报告新增 `offset` 与 `next_offset`（`has_more` 时为 `offset + scanned_nodes`，否则 `None`） |
| `jme/app/api/routes/jkg.py:512` | 路由新增 `offset: int = Query(0, ge=0)` 并透传 |
| `jme/app/schemas/jkg.py:581-582` | 响应模型新增 `offset: int = Field(default=0, ge=0)`、`next_offset: Optional[int] = Field(default=None, ge=0)` |

**默认 `dry_run=True` 严格零写行为不变**：写入段仍在 `if dry_run or not invalidated: return result` 之后，新增字段全部在 return 之前构造。

**新增回归**（`jme/tests/test_jkg_stale_nodes.py`）：

| 行号 | 用例 | 咬住的形状 |
|---|---|---|
| :359 | `test_stale_node_beyond_first_page_is_reachable_via_offset` | 3 健康先建 + 1 陈旧后建；`limit=3, offset=0` → `truncated=True`、`next_offset=3`、`nodes_invalidated=[]`；重复同窗口仍无进展；`offset=3` 续扫 → 命中并软失效尾部、`truncated=False`、`next_offset=None`；健康节点保持 ACTIVE |
| :393 | `test_stale_reconcile_offset_keeps_dry_run_read_only` | 带 offset 的 dry_run 仍 `wrote=False`、节点保持 ACTIVE |
| :405 | `test_stale_reconcile_rejects_negative_offset` | `offset=-1` 抛 `ValidationError` |
| :413 | `test_http_stale_reconcile_accepts_offset` | HTTP 层两段翻页 + `offset=-1` → 422 |

用例走**真实 `MemoryService.create`** 写入链（`_create_memory_real`），不使用裸 INSERT。

### 3.2 P1-02 · 非对称措辞的未标记数值更正漏判

**根因**（审计探针 S3 实测内部量）：守卫条件为 `shared_subject and (sim >= 0.80 or marked)`。当既有记忆无礼貌前缀、新句带前缀时，bigram Jaccard 从 0.8667 掉到 **0.65**，地板不触发且无更新标记 → `numeric_correction=False` → 最终 `INDEPENDENT`，新旧两个值同时以 ACTIVE 共存，既不产生 CONFLICT 提案也不进人工裁决。

| 新句 | 既有句 | sim | 修复前 | 修复后 |
|---|---|---|---|---|
| 请记住 Atlas 项目预算为 250 万元 | Atlas 项目预算为 100 万元 | 0.65 | INDEPENDENT | **CONFLICT** |
| Atlas 项目预算为 250 万元 | Atlas 项目预算为 100 万元 | 0.8667 | CONFLICT | CONFLICT |
| Atlas 项目预算已经改为 250 万元 | Atlas 项目预算为 100 万元 | 0.5455 | UPDATE | UPDATE |

**修改**：`jme/app/core/auto_governance.py:393` —— 移除 `marked` 局部变量与 `sim >= 0.80` 地板，改为 `if shared_subject:`。数值差异（`_numeric_facts_differ`，含金额规范化与纯新增子集豁免）+ 主题隔离即为守卫的充分条件。

**主题隔离保持**：`shared_subject=False` 时守卫仍不触发，不同主题的含数字句子照旧 `INDEPENDENT`，无假阳性冲突。

**新增回归**（`jme/tests/test_auto_governance.py`）：

| 行号 | 用例 |
|---|---|
| :728 | `test_numeric_correction_with_asymmetric_polite_prefix_is_conflict` —— 审计原始复现串断言 CONFLICT；另覆盖 `帮我记住 / 记一下 / 请记住` 三种前缀与**反方向**（旧句带前缀） |
| :754 | `test_numeric_sentences_about_different_subjects_stay_independent` —— 负例对照：Atlas 预算 vs Phoenix 团队人数、带前缀版、以及既有 `我现在2023年去了上海 / 我2022年入职` 全部保持 INDEPENDENT |

**独立实测**（项目外临时脚本，10 例全中，`MISMATCHES=0`）：上述 3 例 + 3 种前缀 + 反方向 + 2 个负例 + `会议改到 3 点` → UPDATE。

### 3.3 P1-03 · iOS 前端 JKG 面板默认传 status=ACTIVE（方案 A）

**根因**：`d4b09d7` 的动机是「用户仍会看到『用户在物流快运行业』这类 PERSON 节点」，但后端 `/nodes` 默认 `status=None` 返回全部（含 INVALID），而前端 `jkgStore.loadNodes` 从不传 status → 软失效后垃圾节点**依旧出现在用户视野**，功能收益无法兑现。边侧相反（`valid_only=True` 默认屏蔽），节点与边默认语义不对称。

**修改**（**后端 `/nodes` 默认契约一字未动**）：

| 位置 | 内容 |
|---|---|
| `src/types/jkg.ts:24-28` | 新增 `export type JkgNodeStatus = 'ACTIVE' \| 'INVALID'` |
| `src/types/jkg.ts:180-186` | `JkgNodeListParams` 新增可选 `status?: JkgNodeStatus`，注释说明"不传即后端全量契约" |
| `src/services/jkg/jkgClient.ts:84` | 新增 `NODE_STATUSES` 常量 |
| `src/services/jkg/jkgClient.ts:576-584` | `listNodes` 校验并透传 `status`；非法值抛 `JkgClientError('validation')` 且不 fetch |
| `src/stores/jkgStore.ts:42-48` | `JkgLoadNodesOptions` 新增 `status?: JkgNodeStatus` |
| `src/stores/jkgStore.ts:74` | `nodeQuery` 类型把 `status` 纳入 `Required<Pick<...>>` |
| `src/stores/jkgStore.ts:112` | `INITIAL_QUERY.nodeQuery` 默认 `status: 'ACTIVE'` |
| `src/stores/jkgStore.ts:391,397,407` | `loadNodes` 解析 `options.status ?? current.nodeQuery.status`，写入 `nodeQuery` 并透传给 client |

面板当前**无节点状态筛选控件**（仅实体类型筛选），按任务书"保持界面简洁"处理：只在列表请求默认传 `status: 'ACTIVE'`，未新增 UI 控件。显式传 `'INVALID'` 的能力已在 store/client 层保留，翻页与重试沿用当前状态筛选，后续加控件无需再改数据层。

**新增回归**：

| 文件:行号 | 用例 |
|---|---|
| `tests/unit/jkgStore.test.ts:346` | P1-03：节点列表默认携带 `status=ACTIVE`（断言真实请求 URL + `nodeQuery.status`） |
| `tests/unit/jkgStore.test.ts:360` | P1-03：显式切换 INVALID 时透传对应状态（且不含 ACTIVE） |
| `tests/unit/jkgStore.test.ts:374` | P1-03：翻页沿用当前状态筛选（`page=2` + `status=INVALID`） |
| `tests/unit/jkgClient.test.ts:190` | P1-03：status 过滤参数被发送 |
| `tests/unit/jkgClient.test.ts:196` | P1-03：不传 status 时保持后端全量契约（URL 不含 `status=`） |
| `tests/unit/jkgClient.test.ts:298` | P1-03：非法 status 抛 validation 且不 fetch |

### 3.4 P2-01 · 超 200 条边截断保护

**根因**：`edges, _edge_total = repo.list_edges(node_id=..., limit=_MAX_STALE_EDGES_PER_NODE=200, offset=0)` —— `_edge_total` 被丢弃，无截断标记。度数 >200 的节点，其第 200 条边之后的来源记忆不参与判定；若唯一仍产出该节点的来源在截断之外，节点会被**误失效**（可逆但属假阳性）。

**修改**：

| 位置 | 内容 |
|---|---|
| `jme/app/jkg/service.py:676` | 新增 `edges_truncated_nodes: set` |
| `jme/app/jkg/service.py:682-690` | 接收 `edge_total`；`int(edge_total) > len(edges)` 时把节点记入截断集合 |
| `jme/app/jkg/service.py:715` | `skipped` 初始化新增 `"edges_truncated": 0` |
| `jme/app/jkg/service.py:718-720` | 判定循环开头：截断节点保守跳过并累加计数，不做陈旧判定 |

**新增回归**：`jme/tests/test_jkg_stale_nodes.py:441` `test_high_degree_node_with_truncated_edges_is_skipped_not_invalidated`

设计要点（避免"跳过"变成空断言）：
1. **正向对照**：真实上限（200）下先 dry_run，断言该垃圾节点**确实**出现在 `nodes_invalidated` 且 `edges_truncated == 0` —— 证明它本来是会被判陈旧的。
2. 再把 `_MAX_STALE_EDGES_PER_NODE` 收窄到 1（任务书明确允许"以最小参数/上限覆盖边界"），使 2 条边装不下。
3. 断言 `skipped["edges_truncated"] >= 1`、该节点**不在** `nodes_invalidated`、且状态保持 `ACTIVE`。

这是对模块常量的边界收窄，**不是** mock 掉拦截层或绕过业务主链路。

### 3.5 P2-02 · `_UPDATE_MARKERS` 补齐中文时间/状态更正词

**根因**：词表含 `改成/改为/换成` 但**不含 `改到`**，故「会议改到 3 点」无标记；叠加 sim=0.3333 低于地板 → `INDEPENDENT`，时间更正不被识别。

**修改**：`jme/app/core/auto_governance.py:56` 新增 `改到、调整到、变为、推迟到、提前到`。

**新增回归**：`jme/tests/test_auto_governance.py:769` `test_time_correction_markers_are_recognised` —— 断言 `has_update_marker("会议改到 3 点") is True`、`relation("会议改到 3 点", "会议在 2 点") == UPDATE`，并逐一验证另外 4 个标记。

**独立实测**：5 个标记 `has_update_marker` 全部返回 True。

> 说明：本项与 P1-02 协同生效 —— P1-02 让数值更正守卫触发，P2-02 提供标记使其走 UPDATE 而非 CONFLICT 分支。

---

## 4. 串行实跑原始摘要

### 4.1 后端全量 + P0-03A 门禁

命令（`D:\JarvisAI\jme`）：

```powershell
$env:FASTEMBED_CACHE_PATH = "D:\JarvisAI\jme\data\models"
.\.venv\Scripts\python.exe -m pytest -q
```

逐字输出：

```
[P0-03A AST] 扫描 286 个 .py；档1 命中 32（豁免后违规 0）；档2 已知风险 28
[P0-03A GATE(plugin)] forced=True safety=27/27 remediation=40/40 total=2473 filters=none collect_only=False ok=True
[P0-03A GATE] forced=True collected=27/27 critical=19/19 remediation=40/40 filters=none
[P0-03A GATE RESULT] collected=67 executed=67 passed=67 failed=0 skipped=0 collect_only=False
[P0-03A GATE(plugin)] RESULT collected=2473 executed=2473 passed=2473 failed=0 skipped=0 collect_only=False
PYTEST_EXIT=0
```

**收集数对账**：审计基线 2465 → 本次 **2473**，差值 **8** = 后端新增用例数（`test_jkg_stale_nodes.py` 5 + `test_auto_governance.py` 3）。`filters=none`、`collect_only=False`、`executed == collected`。

### 4.2 前端类型检查

```powershell
npx tsc --noEmit
```

```
TSC_EXIT=0
```

0 错误（`JarvisMind/` 移出后主仓 tsc 保持干净）。

### 4.3 前端全量单测（单独运行）

```powershell
npx jest --runInBand
```

```
Test Suites: 1 skipped, 89 passed, 89 of 90 total
Tests:       4 skipped, 892 passed, 896 total
Snapshots:   0 total
Time:        50.263 s, estimated 162 s
JEST_EXIT=0
```

**收集数对账**：审计基线 886 passed / 890 total → 本次 **892 passed / 896 total**，差值 **6** = 前端新增用例数（store 3 + client 3）。4 skipped 为既有平台/条件性跳过，与审计基线一致；后端门禁的 0-skip 要求不适用于 Jest。

---

## 5. Jest 抖动的如实披露

前两次单独运行各有 2 个失败，**第三次全绿后才提交**：

| 轮次 | 失败套件 | 失败形态 | 耗时 | exit |
|---|---|---|---|---|
| 1 | `costCenterScreen.test.tsx`、`chatQuickSwitch.test.tsx` | `render function has not been called` / `Exceeded timeout of 5000 ms` | 150.3 s | 1 |
| 2 | `memoryScreen.test.tsx`、`chatStoreMemoryExtraction.test.ts` | `Exceeded timeout of 5000 ms` | 193.1 s | 1 |
| 3 | 无 | — | **50.3 s** | **0** |

**归因证据**：
1. **失败集合每轮轮换**，不是固定用例 → 非确定性代码缺陷。
2. 全部为 **5000ms 超时**类，无一例断言失败。
3. 这 4 个套件经扫描**零 JKG 依赖**（`Select-String -Pattern 'jkg|Jkg|JKG'` → 空），本次改动不可能影响它们。
4. 单独重跑第 1 轮的两个套件：`Test Suites: 2 passed`、`Tests: 11 passed`、`Time: 4.754 s`、exit 0。
5. 耗时 150/193s vs 50s（3–4 倍差）；本机为活跃桌面（msedge 556MB、Weixin、dwm、OpenCode 同时在跑），非安静 CI 环境。

**处置**：未放宽任何超时、未跳过任何用例、未修改这 4 个套件、未用 mock 绕过。仅重跑至全绿。此抖动属本机环境既有问题，已记入项目记忆（#72）。

**取证瑕疵如实登记**：第 1 轮命令用 `Select-Object -Last 25` 截断输出，未保留完整失败清单；第 2、3 轮已保留全量日志。另有一次诊断命令的 `Select-String -Pattern 'PASS'` 误匹配了 React 栈帧中的 `PassiveMount`，产生大量噪声输出——后续改用锚定模式 `^FAIL|^Tests:` 等。

---

## 6. 测试盲区变化

### 本次关闭的盲区

| 审计登记的盲区 | 关闭方式 |
|---|---|
| C-2 **非对称前缀**数值更正无回归（既有用例两句同带前缀或无前缀对称对） | `test_numeric_correction_with_asymmetric_polite_prefix_is_conflict` + 反方向 + 3 种前缀 |
| `reconcile_stale_nodes` **翻页/窗口覆盖**无回归（7 例均为单页全量场景） | `test_stale_node_beyond_first_page_is_reachable_via_offset` 精确构造"首页全健康 + 尾部陈旧" |
| 节点度 >200 的**边截断**无回归 | `test_high_degree_node_with_truncated_edges_is_skipped_not_invalidated`（含正向对照） |
| 默认 `/nodes` 是否应屏蔽 INVALID 无"用户可见性"断言 | 前端 3 个 store 用例断言真实请求 URL 携带 `status=ACTIVE` |

### 仍然存在（本次未在范围内）

- `test_jkg_lifecycle.py` 多数用例仍用裸 SQL 直插记忆/审计行（审计盲区 4）。**本次新增用例未扩大该盲区**——`test_jkg_stale_nodes.py` 的 5 个新用例全部走真实 `MemoryService.create`。
- 生命周期用例的 `_memory_service(manager)` 无 embedding/vector 后端（审计盲区 5，属合理收窄）。

---

## 7. 未覆盖项与后续建议

### 本次未做（不在任务书范围）

- **审计 §6.2 的 4 项未覆盖实测**：B-1a 单字复合词误匹配、`jkg-rules/2` 抽取质量、G-1 `project_id` 透传三情形、MCE 端到端 resolve 运行时验证。
- **审计 P2-03 / P2-04**：`utc_now_iso()` 时间戳非定长、重叠窗口稳态重复重读。任务书只列 P2-01 / P2-02，未扩张。
- **iOS 真机验收**：P1-03 的效果仅由 Jest 断言请求参数验证，**未在真机确认垃圾节点从面板消失**。
- **生产库 / 生产服务**：未触碰。

### 后续建议

1. **生产软失效执行**（需用户单独授权）：先 `POST /api/v1/jkg/sync/reconcile-stale-nodes?dry_run=true&limit=1000` 复核，确认 12 个 v1 节点均在 `nodes_invalidated` 内且 `truncated=false`；若 `next_offset` 非 null，沿其续扫至排空，再显式 `dry_run=false`。**P1-01 修复后必须用 `next_offset` 驱动翻页**，否则仍只覆盖首页。
2. **iOS 真机复核 P1-03**：确认 JKG 面板默认不再显示软失效节点；如需查看已失效节点，后续可加状态筛选控件（数据层已支持 `status: 'INVALID'`，无需再改）。
3. **生产 Qdrant 历史孤儿**：C-1 修复只保证此后不再产生孤儿，历史孤儿仍需一次 `reconcile_vector_state` 或 `rebuild_index`（规模未验证）。
4. **补齐审计 §6.2 的 4 项实测**，再对第二阶段做最终关门复审。
5. **Jest 抖动**：建议在安静环境（或 CI）跑前端验收；本机活跃桌面负载会随机触发 5s 超时假失败。

---

## 8. 零污染核验

- 生产库 `jme\data\jme.db` SHA-256 任务前后一致：`352964C7FA3E4EF0E71F5FE4FC94FB2810C1742B0A02AE40C9D005D8EF2EDC55`
- `jme/data/models` 清单与字节数未变，无模型下载
- `jme/app/database/` 零改动，零 DDL，Schema 仍 v6
- 8777 全程未启动、未访问
- 独立验证脚本与全量日志位于项目外 `%TEMP%\opencode\stage2_verify\`，任务结束后已删除
- 最终 `git status`：

```
## main...origin/main
 M deliverables/reports/JARVISAI-PROJECT-STRUCTURE-REPORT-2026-11-20.md
?? .opencode/
?? deliverables/reports/JARVIS-QWEN4MAX-INCREMENTAL-AUDIT-2026-11-22.md
```

三项残留**全部先于本任务存在**，未纳入任何提交。本报告为新增文件，按任务书"只暂存本任务精准修改的文件"红线，**未自动提交**，是否纳入版本管理待负责人指示。

---

报告完 · STAGE2-P1-CLOSURE-01 · 2026-11-22 · 完成基线 `d941da8`
