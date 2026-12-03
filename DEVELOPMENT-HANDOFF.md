# DEVELOPMENT-HANDOFF.md · JarvisAI 2.0 开发交接

> **这是仓库唯一有效的交接入口。** 最近更新：2026-11-20，基线 `main` @ `7f813cd`，与 `origin/main` 同步。
> 本文所有数字均为 **2026-11-20 本机实跑**，命令见 §10，可复现。
> 2026-11-20 的文档合并与安全处置细节见 [`JARVIS-HANDOFF-CLEANUP-01-REPORT.md`](docs/04-开发记录/JARVIS-HANDOFF-CLEANUP-01/JARVIS-HANDOFF-CLEANUP-01-REPORT.md)。

---

## 0. 三分钟速览

| 项 | 状态 |
|---|---|
| 分支 / HEAD | `main` @ `7f813cd`，与 `origin/main` 完全同步（ahead 0 / behind 0） |
| 工作区 | 干净（文档改动已就绪，等待负责人确认提交） |
| 后端测试基线 | **1546 收集 / 1546 通过 / 0 失败 / 0 跳过**（`scripts/run_tests.py`，含强制门禁） |
| 前端 Jest | **724 通过 / 4 跳过 / 0 失败**（86 个测试文件） |
| TypeScript | `tsc --noEmit` 退出码 0 |
| 数据库 | JME `schema_version=6`，**v6 冻结**；新增表走独立版本线 |
| P1 签名密钥 | **已于 2026-11-20 轮换**，现役指纹 `53184a35d83e5b90` |
| 已授权任务 | **无。** 等待负责人裁定 |
| 最高风险 | ① A-01 新环境无受支持初始化路径；② Git 历史中的旧密钥值（已作废，见 §3.2） |

**接手第一件事**：读 §3（最高风险）与 §6（禁止事项），再看 §7 决定做什么。

> **不要相信的旧说法**：根目录曾有两份自称“最新”的交接文档（`docs/10-Agent交接/当前交接/` 与 `docs/09-历史归档/历史文档索引/`），二者都停在 `71311ed` / 11-17，且互相矛盾。已归档，见 §9。

---

## 1. Git 与工作区状态

| 项 | 值 |
|---|---|
| 仓库 | `D:/JarvisAI` |
| 远端 | `origin` → `https://github.com/2642086672/JarvisAI.git`（**PRIVATE**，`gh repo view` 已核实） |
| 当前 HEAD | `7f813cd`（`docs: finalize the sync report commit table`） |
| 历史深度 | `71311ed` → `9144caa` 之间新增 38 个提交：JKG 基础、JMR-05/06/07/08、六轮独立审计整改（最终 **PASS**）、前端/后端积压工作 |

### 1.1 最近提交（新→旧）

| hash | 说明 |
|---|---|
| `7f813cd` | 交接/同步报告收尾 |
| `9144caa` | **JMR-00~08 六轮独立审计最终 PASS**（本阶段功能边界） |
| `c932538` | JKG 核心基础 |
| `6f262f0` | JMR-07 服务、审核桥与 HTTP 面 |
| `8478dab` | JMR-06 持久成本治理 |
| `e702275` | JMR-05 持久调度引擎 |
| `71311ed` | JW-03-R1 已审批记忆保护（上一个交接的基线） |

---

## 2. 已完成任务链（截至 2026-11-20）

| 编号 | 主题 | 状态 | 报告 |
|---|---|---|---|
| JW-00 | 直写路径开关（POST/PATCH 与候选审批链隔离） | 完成 | `docs/04-开发记录/JW/JW-00-REPORT.md` |
| JW-01 | 遗忘审批（request → approve 两步 + 一次性令牌） | 完成 | `JW-01-REPORT.md` |
| JW-02 | 四条生命周期写入治理 | 完成 | `JW-02-REPORT.md` |
| JW-03 / JW-03-R1 | 已审批记忆保护 + 删 PATCH 桥接 | 完成 | `JW-03-REPORT.md` |
| JMR-00~08 | 记忆反思全链（检测→提案→审核→调度→成本→隐私→验收） | **完成，六轮独立审计 PASS** | `docs/03-功能模块/JMR/JMR-00-08-Final-Completion-and-Audit-Report.md` |
| JKG-CORE-01 | 知识图谱核心基础 | 仅代码（无表、无 API、无界面） | `docs/03-功能模块/JKG/JKG-CORE-01-Core-Design-and-Migration-Plan.md` |

### 2.1 JMR 现状（与旧文档差异最大的地方）

旧交接写「JMR 无 HTTP、无 UI、未验收、3 个测试失败」。**该结论已失效**：

- 服务端已装配：`jme/app/jmr/` 18 个模块 + `/api/v1/jmr/*` 路由（含 `/scheduler`、`/scheduler/tick`、`/cost`）。
- 前端已接入：`src/features/jmr/`（`JmrWorkspace.tsx`、`JmrAutoExecuteSection.tsx`、`memoryCareModel.ts`）挂进 `app/(tabs)/memory.tsx`。
- 六轮独立审计：FAIL → FAIL → CONDITIONAL → CONDITIONAL → CONDITIONAL → **PASS**（`eeceffe` 代码 / `c20bd65`、`9144caa` 文档）。
- 干净 checkout 全量：**1546 / 0 / 0**；Schema v6 不变，JMR 零 DDL。

> 审计基线写作 `7e8619d`，最终结论落在 `9144caa`。**以 `9144caa` 的最终报告为准**，`7e8619d` 只是中间轮次基线。

---

## 3. ⚠️ 未解决的最高风险

### 3.1 A-01：新环境从零安装 JME 没有受支持路径（重大）

- `jme/data/jme.db` 不在 Git 中；`jme/app/init_db.py` 直接 `sys.exit(2)`，`MigrationRunner.apply_pending()` / `initialize()` 等抛 `MigrationBlocked`。
- `scripts/start.ps1` 明确不触发建库/迁移；`create_app()` 启动时零数据库连接。
- 测试能建库靠的是 `jme/tests/_fixtures/schema_factory.py`（test-only）。

后果：**新克隆无法按文档从零跑起一个可用 JME**。这是 P0-03A fail-closed 与可部署性的真实冲突。**未经授权不要解除迁移阻断。**

### 3.2 A-02：签名密钥曾泄露到 Git 历史（已于 2026-11-20 轮换）

事实（2026-11-20 只读核实）：

| 项 | 值 |
|---|---|
| 泄露文件 | `jme/.p1_grant_key`（`jme/` 下一级，**不是** `jme/data/`） |
| 引入 commit | `2d05c68`（已推送 `origin/main`） |
| 仍可取回 | **是**，`git show 2d05c68:jme/.p1_grant_key` |
| 泄露密钥指纹 | `fa5ae172123ef01b` |
| 现役密钥指纹 | **`53184a35d83e5b90`**（2026-11-20 轮换后） |
| 轮换前指纹 | `08645269cc82caa4`（与泄露值不同） |

关键结论（用不可逆指纹验证，不接触密钥本身）：

1. **现役密钥 ≠ 泄露密钥**。泄露值从未作为当前服务签发过任何仍在使用的凭据。
2. 轮换前库内 12 条 `content_fingerprint` **全部**由当时的现役密钥签发，**0 条**由泄露密钥签发（`APPROVED` 10 / `PENDING_AUTHORIZATION` 2）。
3. `jme/.p1_grant_key`（泄露值那份）文件时间 **11-12 22:04**，是历史遗留副本；`jme/data/.p1_grant_key` 为 **11-16 10:04**。也就是说泄露值在 11-12～11-16 之间曾是运行密钥，之后被现役密钥取代。

**2026-11-20 已完成的处置（JARVIS-HANDOFF-CLEANUP-01）**：

| 动作 | 结果 |
|---|---|
| 现役密钥轮换 | `08645269cc82caa4` → **`53184a35d83e5b90`**（服务停止状态下执行，生产加载器回读验证一致） |
| 泄露副本移出仓库 | `jme/.p1_grant_key` → `D:/JarvisAI-private/leaked-p1-grant-key/` |
| `data/.jme_token` 散落副本 | → `D:/JarvisAI-private/stray/` |
| 全量备份 zip | → `D:/JarvisAI-private/JarvisAI_2.zip` |

**轮换的已知后果**：库内 12 条 `content_fingerprint` 全部失配（fail-closed，符合 `fingerprint.py` 注释声明的行为）。10 条已审批记忆不受影响；2 条 PII 候选本就因 003-C 未实现而无法审批，且错误码仍由 PII 检查先拦。代码里**没有**重算候选指纹的接口，已登记为 `HANDOFF01-B01`。

**仍未做（需单独授权）**：递增 `grant_key_version`（`grants` 表 0 行，当前无实际收益）、改写 Git 历史（需强制推送，会重写所有 commit hash）。
**注意**：仓库为 PRIVATE，历史中的泄露值目前对持有仓库读权限者可见，但它**不是现役密钥**，不具备签发能力。

### 3.3 A-03：没有人员级身份认证

所有 JME HTTP 接口只校验共享 `X-API-Token`；`authentication_level` 恒为 `API_TOKEN_SHARED`，`authorization_verification_result` 恒为 `NOT_VERIFIED`。**禁止宣称“人员级身份认证已完成”。**

### 3.4 A-04：P1 统一写入治理默认关闭

`JME_P1_GOVERNANCE_ENABLED` 默认关。**本机数据库 `system_settings` 里 `p1.governance_enabled=1`**，即本机实例已启用（11-12 设定）。启用后 `lifecycle_service` 多处 `memory_repo.update` 会被连接级门拦。**未做影响评估不要动这个开关。**

### 3.5 A-05：全量备份 `JarvisAI_2.zip` 曾含现役密钥（已处置）

| 项 | 值 |
|---|---|
| 原路径 | `D:/JarvisAI/JarvisAI_2.zip`（275,662,714 B，未跟踪） |
| 内含 | `jme/data/.jme_token`（与现役 token 相同）、`jme/data/.p1_grant_key`（与**轮换前**的现役密钥相同）、`jme/data/jme.db` 及 8 份历史库备份、`jme/.p1_grant_key`（泄露值） |
| Git 历史 | **未进入**（`git log --all` 无记录） |
| 现状 | **已移至 `D:/JarvisAI-private/`**（2026-11-20）；其中旧密钥已随轮换作废 |

已核实：日志类条目中**没有**出现现役 token 明文（0 命中）。该目录还带有 `_README.txt` 清单（大小 + sha256 前 16 位）。**不要拷回仓库，不要 `git add -f`。**

`JarvisAI.zip`（152,974 B）**保留**：54 个条目全是 V1.0 前端快照，无 token、无密钥、无数据库。

---

## 4. 项目结构

```text
D:/JarvisAI/
├── app/                      # Expo Router 页面（对话 / 记忆 / 成本 / 设置 + Stack）
├── src/                      # 前端业务层（128 个 ts/tsx）
│   ├── services/ai/          # 聊天引擎、上下文、模型选择、Persona
│   ├── services/cost/        # 成本中心（COST-UI-01 已接入）
│   ├── services/jme/         # JME HTTP 客户端、检索、提取
│   ├── services/budget/      # 预算门禁与账本
│   ├── services/database/    # expo-sqlite 与 v1..v6 迁移
│   ├── services/repositories/
│   ├── services/security/    # SecureStore
│   └── stores/               # zustand
├── tests/                    # 86 个前端测试文件
├── jme/                      # Python 后端（144 个 .py）
│   ├── app/api/routes/       # HTTP 路由（含 jmr.py、governance.py）
│   ├── app/core/             # 错误、去重、敏感信息、生命周期、安全门、指纹
│   ├── app/database/         # models、migrations（v6 冻结）
│   │   ├── migrations.py     # 主迁移线，末位必须是 6
│   │   └── backup.py         # 备份/恢复
│   ├── app/governance/       # P0-1/P1 治理层（默认关）
│   ├── app/jmr/              # 记忆反思（18 模块，已装配）
│   ├── app/jkg/              # 知识图谱核心（无表、无 API）
│   ├── app/services/         # 记忆、审批、生命周期、遗忘、修改、混合检索、抽取
│   ├── tests/                # 70 个 pytest 文件
│   ├── p0_gate_dist/         # pytest11 门禁分发包
│   └── scripts/              # 启动、LAN 测试、备份/恢复、v6 升级
├── docs/                     # 当前事实文档（重组后，见 docs/DOCUMENT_INDEX.md）
├── deliverables/             # 历史交付报告与测试证据
└── SMALL-ISSUES-BACKLOG.md   # B 类问题台账
```

技术栈：FastAPI + SQLAlchemy 2.0 + SQLite（权威）+ Qdrant（可重建索引）+ FastEmbed；前端 Expo + TypeScript。

---

## 5. 数据库与接口

### 5.1 数据库

| 项 | 状态 |
|---|---|
| 主迁移线 | **v6 冻结**，`MIGRATIONS` 末位必须是 6 |
| 本机表数 | 33 |
| 记忆 | `memory_records` 183（ACTIVE 171 / MERGED 7） |
| 候选 | `memory_candidates` 24（PENDING 2 / APPROVED 12 / REJECTED 10） |
| 独立版本线 | `memory_forget_requests`、`memory_modification_requests`、`p1_*`、`jmr_*`、`jkg_*` |
| 安装方式 | 首次调用对应 API 时惰性安装，`CREATE ... IF NOT EXISTS` only |

### 5.2 JMR 接口（JMR-05/06/08 新增）

| 方法 | 路径 | 作用 |
|---|---|---|
| GET | `/api/v1/jmr/cost` | 成本账本、预占、拒绝、降级（只读，不发起模型调用） |
| GET | `/api/v1/jmr/scheduler` | 调度器快照（只读） |
| POST | `/api/v1/jmr/scheduler/tick` | 单趟调度（拉取式，不起守护进程） |

---

## 6. 架构约束与禁止事项

### 6.1 冻结的架构决策（不得单方面更改）

| # | 约束 | 依据 |
|---|---|---|
| 1 | **`MIGRATIONS` 冻结在 v6**，不得新增 v7 | 27 条启动安全用例断言 |
| 2 | **JME 是唯一权威记忆存储**，JKG 不得替代 | 架构设计 |
| 3 | **JMR 不直接写权威记忆** | 已核实 `jme/app/jmr/*.py` 零 `MemoryRecord(` 调用 |
| 4 | **SQLite 权威，Qdrant 可重建**；向量失败不回滚已提交结论 | JME-4/5 |
| 5 | **软删除保留行**，不物理删除记忆 | 审计可追溯 |
| 6 | **`JmeError.code` 是类属性**，必须用异常子类改响应 code | JW-00/JW-02 实测 |
| 7 | **服务端标签 `shared-api-token:...` 不得写入 `metadata_json`** | JW-02 实测 |

### 6.2 绝对禁止事项

**Git / 部署**
1. 禁止 `git reset --hard`、`git clean`、`git checkout --`、`git stash` 等破坏工作区的操作
2. 禁止未经负责人明确要求 commit / push
3. 禁止任何生产部署、生产数据库迁移
4. 禁止清理 `jme/data/`（含 token、db、密钥、Qdrant、模型缓存）
5. 禁止改写 Git 历史来“解决”密钥泄露；轮换才是根治，历史清理需单独授权

**测试**
6. 禁止删除、skip、xfail 既有测试
7. 禁止降低断言强度、修改 27/40 门禁下限
8. 禁止用 `--noconftest`、`-k`、`-m`、`--ignore` 绕开门禁跑子集（会 exit 2）

**安全**
9. 禁止绕过 JW-01 遗忘审批（`approve()` 是唯一删除路径）
10. 禁止重新打开 `DELETE` / `/forget` 直删能力
11. 禁止以客户端传入的 `actor` 字符串作为身份认证依据
12. 禁止宣称人员级身份认证已完成（必须标 `NOT_VERIFIED`）
13. 禁止重新引入「凭据 + 客户端载荷」授权组合
14. 禁止未做影响评估就启用 / 停用 `JME_P1_GOVERNANCE_ENABLED`

**范围**
15. 禁止顺手修 B 类问题
16. 禁止擅自扩大任务范围
17. 禁止未授权启动新任务

---

## 7. 下一项任务

### 7.1 当前状态：**无已授权任务**

### 7.2 候选任务（均未授权）

| 优先级 | 候选 | 说明 |
|---|---|---|
| P0 | 新环境 JME 初始化（A-01） | 空库单事务建库，或明确“只支持恢复既有库” |
| P1 | `D:/JarvisAI-private/` 处置 | 加密归档后删除，或直接删除（含旧密钥与全量备份） |
| P1 | 前端接 modification request（JW03-B01） | App 内归档/恢复已审批记忆 |
| P2 | JKG 建表方案独立审批 | 随后做实体抽取、查询接口、界面 |
| P2 | 成本中心对账 | 已接入（COST-UI-01），需核对口径 |
| P3 | `grant_key_version` 递增 | `grants` 表 0 行，属预留加固，可在 003-C 落地时一并做 |
| P3 | 人员级身份 / 003-C | 架构级 |

### 7.3 授权边界模板（供负责人填写）

```text
任务编号：______
授权范围：______（明确列出允许修改的文件 / 接口）
明确禁止：______
数据库变更：允许 / 不允许
接口兼容性：必须保持 / 可调整（需说明影响）
交付形式：单一整合报告（默认）
停止条件：______
```

---

## 8. B 类问题台账

`SMALL-ISSUES-BACKLOG.md`。规则：只追加，不删除历史条目；已解决的标注「已解决」并保留原记录。**不要顺手修。**

需关注：

| 编号 | 摘要 | 严重度 |
|---|---|---|
| `JW03-B03` | 签名密钥仍在 Git 历史（已轮换，值已作废；见 §3.2） | 低（已降级） |
| `JW03-B01` | 前端未接申请单流程，App 内无法归档已审批记忆 | 中 |
| `HANDOFF01-B01` | 轮换密钥后无候选指纹重算接口 | 低 |
| `HANDOFF01-B02` | `09-历史归档/` 下 65 条链接不再维护 | 轻微 |
| `GITSYNC-B03` | 门禁把环境性 skip 判为失败（FastEmbed 缓存路径） | 低 |

---

## 9. 交接文档的历史版本（别再读这些）

| 文件 | 状态 |
|---|---|
| `docs/09-历史归档/历史文档索引/DEVELOPMENT-HANDOFF-2026-11-17.md` | 11-17 审计版交接；已移入归档，顶部有新旧结论对照表 |
| `docs/09-历史归档/历史文档索引/README.md` | 11-17 文档集的旧索引；已声明链接不再维护 |
| `docs/06-审核报告/独立审计/JarvisAI-2.0-Full-Project-Audit-Consolidated-2026-11-17.md` | 11-17 审计汇总，历史记录 |
| `docs/10-Agent交接/历史交接/JarvisAI-Handover.md` | 11-09 项目交接，历史记录 |
| `docs/04-开发记录/JARVIS-GIT-SYNC-01/JARVIS-GIT-SYNC-01-REPORT.md` | 11-20 同步报告（38 提交、安全检查、测试结果） |
| `docs/04-开发记录/JARVIS-HANDOFF-CLEANUP-01/JARVIS-HANDOFF-CLEANUP-01-REPORT.md` | 11-20 文档合并与安全处置详细报告 |

---

## 10. 环境与命令速查

### 10.1 工具链

| 项 | 值 |
|---|---|
| 后端 | `jme/.venv`（CPython 3.13.14） |
| 前端 | Node v24.19.0 / npm 11.17.0 |
| 数据库 | SQLite（JME `jme/data/jme.db`；App 端 expo-sqlite） |
| 测试门禁 | 强制全量；子集运行 exit 2 |

### 10.2 常用命令

```bash
# 后端全量测试（推荐入口，自带独立 basetemp）
cd D:/JarvisAI/jme
./.venv/Scripts/python.exe scripts/run_tests.py

# FastEmbed 模型缓存：不设此变量时 test_embedding 会 skip 并触发门禁 exit 2
FASTEMBED_CACHE_PATH=D:/JarvisAI/jme/data/models ./.venv/Scripts/python.exe -m pytest -q

# 前端
cd D:/JarvisAI
npx tsc --noEmit
npx jest --runInBand

# 启动后端（工厂模式，必须 -m app.main；不要用 uvicorn app.main:app）
cd D:/JarvisAI/jme
./.venv/Scripts/python.exe -m app.main

# Git 核对
git rev-parse --short HEAD
git rev-list --left-right --count HEAD...origin/main
```

### 10.3 环境陷阱

| 陷阱 | 说明 |
|---|---|
| 门禁强制全量 | `-k`/`-m`/单文件都会 exit 2，是拒绝，不是失败 |
| 后端启动方式 | `app/main.py` 是 `create_app()` 工厂，没有模块级 `app` |
| FastEmbed 缓存 | 默认查 `%TEMP%/fastembed_cache`；模型实际在 `jme/data/models`。测试不传 `cache_dir`，需设 `FASTEMBED_CACHE_PATH` |
| Windows 文件锁 | SQLite 临时目录清理用 `shutil.rmtree(ignore_errors=True)` |
| GitHub 网络 | 本机偶发 `github.com:443` 握手超时（DNS 到 20.205.243.166 时）；`api.github.com` 通常可用。临时可用 `-c http.curloptResolve=github.com:443:140.82.112.3` 绕过，**不要写死进配置** |
| 探针脚本 | 用完必须删，不要留在仓库 |

---

## 11. 本阶段关键数字（2026-11-20 现场核实）

| 指标 | 值 | 核实方式 |
|---|---|---|
| 后端测试 | **1546 收集 / 1546 通过 / 0 失败 / 0 跳过** | `scripts/run_tests.py` 实跑 |
| 安全专项门禁 | `collected=67 executed=67 passed=67 failed=0` | 同上 |
| 全量门禁 | `safety=27/27 remediation=40/40 total=1546` | 同上 |
| 前端 Jest | 724 通过 / 4 跳过 / 0 失败（86 文件） | `npx jest --runInBand` |
| 前端 tsc | 退出码 0 | `npx tsc --noEmit` |
| 后端测试文件 | 70 个 / 1239 个 test 函数 | 目录与 `grep` 实数 |
| 后端 Python 文件 | 144 个 | `find jme/app -name '*.py'` |
| 前端 ts/tsx | 128 个 | `find src` |
| 数据库表 | 33 张 / schema v6 | 只读查询 |
| Git | HEAD 与 `origin/main` 同 hash | `git` 实查 |
| 坏相对链接 | 当前文档 **7** 条（均为有意保留）/ 归档 65 条 | 链接检查脚本 |
| P1 签名密钥 | 指纹 `53184a35d83e5b90`（2026-11-20 轮换） | `key_material.load_grant_key` 回读 |

---

## 12. 交接检查清单

- [ ] `git log --oneline -3` 顶部是 `7f813cd`（或负责人指定的新 HEAD）
- [ ] `git status --porcelain` 里只有本次文档改动（或为空）
- [ ] `git rev-list --left-right --count HEAD...origin/main` 输出 `0 0`
- [ ] 后端全量 1546/1546（设 `FASTEMBED_CACHE_PATH` 后）
- [ ] `npx tsc --noEmit` 退出码 0
- [ ] 读 §3 的 A-01 ~ A-05
- [ ] 读 §6 禁止事项
- [ ] 读 `docs/04-开发记录/问题台账/KNOWN-ISSUES.md` 的 A/B 台账
- [ ] 需要新任务时，让负责人填 §7.3 边界模板

---

_本交接文档基于 2026-11-20 本机实跑核实编写；11-17 版现场结论保留在归档目录。_
