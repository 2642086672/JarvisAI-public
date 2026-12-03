<div align="center">

<img src="assets/preview.jpg" alt="JarvisAI 2.0 界面预览" width="100%" />

# JarvisAI

**更智能 · 更安全 · 更有价值的个人 AI 助手**

[![Stars](https://img.shields.io/github/stars/2642086672/JarvisAI-public?style=flat-square&logo=github&label=Stars)](https://github.com/2642086672/JarvisAI-public/stargazers)
[![Models](https://img.shields.io/badge/Models-GPT--6.2_Astra_%7C_Claude_Haiku_5.5_%7C_Claude_Sonnet_5.5_%7C_Qwen4--Max_%7C_DeepSeek_V4.1_Flash-8A2BE2?style=flat-square)](#开发进度)
[![Version](https://img.shields.io/badge/Version-2.0-blue?style=flat-square)](#开发进度)

[![iOS](https://img.shields.io/badge/iOS-Expo_Go-000000?style=flat-square&logo=apple&logoColor=white)](#快速开始)
[![React Native](https://img.shields.io/badge/React_Native-0.88-61DAFB?style=flat-square&logo=react&logoColor=black)](#快速开始)
[![TypeScript](https://img.shields.io/badge/TypeScript-6.0-3178C6?style=flat-square&logo=typescript&logoColor=white)](#快速开始)
[![Python](https://img.shields.io/badge/Python-3.13-3776AB?style=flat-square&logo=python&logoColor=white)](#快速开始)
[![License](https://img.shields.io/github/license/2642086672/JarvisAI-public?style=flat-square)](LICENSE)

[![语言](https://img.shields.io/badge/%E8%AF%AD%E8%A8%80-%E7%AE%80%E4%BD%93%E4%B8%AD%E6%96%87-red?style=flat-square)](#社区参与)
[![PRs Welcome](https://img.shields.io/badge/PRs-welcome-brightgreen?style=flat-square)](CONTRIBUTING.md)

</div>

> 预览图为概念设计，部分展示功能（账户体系、主动提醒等）仍在开发中，实际状态以下方进度表为准。

个人自用的 iPhone AI 助手：有长期记忆的个人 AI 中枢。

- **手机端**：React Native 0.88 + Expo SDK 58 + TypeScript，运行在 Expo Go 中；聊天与配置存手机 SQLite；API Key 与记忆服务 Token 只进 iOS Keychain。
- **记忆服务（JME）**：本机 Python + FastAPI，SQLite 为权威存储，FTS5 加本地向量（Qdrant + FastEmbed）混合检索。
- **模型**：手机直接请求 OpenAI 兼容服务商，不经过 JME。
- 无账号、无云同步、不上架。

> 本页是开发进度快照，**不是实时数据**。更新日期 2026-11-25，基于提交 `14e7250`。状态以仓库代码和测试为准，没做的不写成已做。

## 社区参与

本仓库是公开快照，欢迎试用、提建议与贡献代码：

- **报 Bug / 提功能建议**：[Issues](https://github.com/2642086672/JarvisAI-public/issues)（有模板）。
- **开放讨论**：[Discussions](https://github.com/2642086672/JarvisAI-public/discussions)。
- **贡献代码**：Fork 后拉分支提 PR，流程与硬性约束见 [CONTRIBUTING.md](CONTRIBUTING.md)。被采纳的改动会同步回主仓库。
- **许可**：代码与文档采用 [Apache-2.0](LICENSE)；个人记忆数据与 JarvisAI 品牌不在许可范围内、保留所有权利（见 [NOTICE](NOTICE)），fork 或再分发前请先移除这些内容。

---

## 开发进度

状态说明：**可用** 已实现并接入运行链路；**待验收** 已实现并接入，但还没有独立验收结论；**部分** 有实现但有明确缺口；**仅代码** 代码存在但未接入运行链路；**未开始** 没有实现。

### 核心记忆系统

| 模块 | 状态 | 说明 |
|---|---|---|
| JME 记忆引擎 | 可用 | 存储、混合检索、候选审批、生命周期、两步遗忘、已审批记忆保护、备份恢复 |
| JME 自动写入 | 待验收 | 普通事实经候选→审批自动写入（chatStore 已接入）；敏感信息 HOLD 待授权；凭据一律拒绝。2026-11-21 独立审计发现的 A 级向量孤儿与 B 级数值更正误判已于夜间修复并带回归（`45f3b59`/`e8d6366`），**修复本身尚待独立复审** |
| MCE 跨会话记忆注入 | 可用 | 聊天前 `/memories/context` 检索注入；ACTIVE/过期/敏感/相关性过滤；空结果与失败不回退无过滤旧接口（仅 404 回退且仍过客户端闸门）。A-1/A-2/B-1 整改经独立复审闭环；复合词误匹配与降级模式召回缺口已修/已登记 |
| MCE-01A/01B 项目上下文 | 待验收 | 后端只读重建与冲突裁决（MCE-01A）；会话↔项目绑定 UI、项目作用域 Capture 待审、按项目过滤召回且 fail-closed（MCE-01B，v007 本地迁移）均已落地；真机手测待执行 |
| 记忆概览与整理 | 待验收 | 服务端确定性摘要，加手机端本地模型整理（默认关闭） |
| JMR 记忆反思 | 可用 | 重复、冲突、状态变更、摘要提案；审核接口与手机端审核页；成本治理与调度器；自动执行默认关闭、需用户授权。六轮独立审计 PASS；残余 D-1~D-4 已于夜间修复并带回归（`e8d6366`），待独立复审。**生产治理开关保持关闭**；启用须按「先装表、后启用」迁移方案（门禁激活后拒绝引用 memory_records 的 DDL，见 JMR-GOVERNANCE-READINESS-AND-MIGRATION） |
| JKG 知识图谱 | 可用 | INT-02~05 完成：正式装配、只读 API 与管理界面、生命周期增量同步、历史建图、租约 worker（默认关闭）；新增 `/jkg-admin` Web 图谱控制台与受控节点/边管理 API（JKG-WEB-ADMIN-01）。生产已安装启用；抽取质量评测台与可逆软失效已落地；A-1/A-2 已修复带回归。**生产陈旧节点清理未执行**；修复待独立复审 |
| 对话历史归档与检索 | 未开始 | 目前只有会话列表，没有历史会话搜索 |
| 项目记忆 | 部分 | 会话项目绑定与项目作用域记忆已落地（MCE-01B）；项目实体、任务记录未开始 |
| 记忆智能化 | 部分 | 去重、合并、冲突检测、过期归档、摘要已有；数值/金额/日期更正优先于去重捷径（夜间修复）；衰减、价值评估、关联发现未做 |

### 应用功能

| 模块 | 状态 | 说明 |
|---|---|---|
| 对话 | 可用 | 真实流式聊天、多会话、模型选择、Persona、停止与重新生成 |
| 多服务商 | 可用 | OpenAI 兼容接口；价格存数据库表，不写死在代码里 |
| 成本中心 | 可用 | 真实本地账本；20 元开发预算，50% / 80% / 90% 预警，100% 硬停 |
| 记忆页 | 可用 | 记忆列表、搜索、概览、整理建议审核、JMR 审核工作区、JKG 图谱工作区与历史建图管理 |
| 语音 | 未开始 | 3.0 范围 |
| 工具调用 | 待验收 | ToolRegistry 工具循环（AGENT-TOOLS-01/01B/02）：`web_search` / `web_fetch`，最多 4 轮工具 + 1 轮收口；联网开关开启才下发 `tools`；SSRF 拦截内网/本机/变形 IP；网页内容包裹不可信边界。免 Key 自动搜索（必应 + DuckDuckGo）与阿里云原生 `enable_search`（auto 命中 DashScope 域名时）。**独立审计发现 P1：不可信包裹闭合标签可经 HTML 实体解码逃逸，待修复**；真机验收未做 |
| 电脑工作台（PC-BRIDGE-01） | 待验收 | 手机远程监控/接力本机 OpenCode：独立 `pc-bridge` 服务（Python 标准库，默认 127.0.0.1:8788，`--allow-lan` 才局域网）；白名单项目、Bearer 鉴权、`shell=False`、进程树终止；聊天侧仅暴露只读 `pc_bridge_status`。阶段四独立安全审计 CONDITIONAL PASS（远程执行面 37 项探针通过）。OpenCode 端到端需账户额度（实测 402），远程审批通道不可用（501）；真机与真实 `--allow-lan` 联调未做 |
| 自动模型路由 | 未开始 | 只有手动选择与默认模型 |

### 质量状态

| 项 | 结果 |
|---|---|
| 后端 pytest | 2513 通过 / 0 失败 / 0 跳过（2026-11-22，HEAD 368fa07 macOS 实跑，含强制安全门禁 67/67，filters=none；**11-25 未重跑**） |
| 前端 Jest | 1116 通过 / 4 跳过 / 0 失败（2026-11-25，HEAD 14e7250 Windows 实跑；110 个套件中 109 通过、1 跳过） |
| pc-bridge 单测 | 48 通过 / 0 失败 / 0 跳过（2026-11-25，`python -m unittest discover`） |
| TypeScript / iOS 打包 | `tsc --noEmit` 0 错误；`expo export --platform ios` 成功（2026-11-25 实跑） |
| 数据库 Schema | 冻结在 JME v6，未执行任何迁移；本阶段零 DDL（`1c98749..14e7250` 对 jme/migrations 的 diff 为空） |
| 已知盲区 | 阶段四审计 P1（不可信包裹闭合标签逃逸）待修复；PC-BRIDGE OpenCode 端到端需充值（402）、远程审批 501；手机到真实后端联调默认不运行；iPhone 真机验收未做；夜间审计修复尚待独立复审；生产治理开关保持关闭（先装表后启用）；生产 JKG 12 个 v1 陈旧节点未清理 |

### 近期里程碑

| 日期 | 内容 |
|---|---|
| 2026-11-19 | JKG Core 离线核心落地（三张表设计、去重规则、只读查询、生命周期兼容） |
| 2026-11-19 | JMR-05 调度引擎、JMR-06 成本治理落地 |
| 2026-11-20 | JMR-00~08 经六轮独立审计判定 PASS（关闭 4 个 Critical 与约 16 个 P1） |
| 2026-11-20 | JKG Schema 显式安装器（版本 2）与决策记录、运行手册落地 |
| 2026-11-21 | JKG 安装器补齐覆盖缺口：空库、逐表数据完整性、API 与启动不自动建表；静态门禁豁免收窄到具名函数 |
| 2026-11-21 | JKG-INT-02~05 落地：正式装配、只读 API 与管理界面、生命周期同步、历史建图；生产安装启用并执行历史建图（12 节点/6 关系）；租约 worker 落地（默认关闭） |
| 2026-11-21 | MCE-01A 只读项目上下文重建与冲突裁决落地；JME-MEMORY-CONTEXT-01 A-1/A-2/B-1 整改经独立复审闭环 |
| 2026-11-21 | Qwen4-Max 独立只读审计：JKG/JEA 各 1 个 A 级、9 个 B 级；MCE 基础版与 JMR 残余项有条件通过（报告见 deliverables/reports） |
| 2026-11-22 | 夜间审计清零：A-1 游标停摆/C-1 孤儿向量复活修复，B 级全部修复带回归；JKG 可逆软失效、JMR 治理启用分层与迁移方案、统一 JME-JMR-JKG-MCE 闭环 e2e（零 mock）落地；干净 worktree 全量验证通过 |
| 2026-11-22 | Stage2 落地：MCE-01B 会话项目绑定与 Capture 闭环、UI-POLISH-01/02 Apple 风格主题与组件、JKG-WEB-ADMIN-01 `/jkg-admin` Web 控制台；macOS 适配（open-expo-jme.sh 一键启动）并在本机全量验证 |
| 2026-11-25 | AGENT-TOOLS-01：ToolRegistry 工具调用循环 + `web_search` / `web_fetch` + SSRF 防护 + 工具轨迹 UI（`27770ba`/`1bb0f74`） |
| 2026-11-25 | AGENT-TOOLS-01B/02：阿里云原生 `enable_search`（Beta）；免 Key 自动搜索路由（必应 + DuckDuckGo）与工具循环收口修复（`fa61cd3`/`1f24388`） |
| 2026-11-25 | PC-BRIDGE-01：独立 pc-bridge 服务 + 手机电脑工作台 + 只读 `pc_bridge_status`（`8aa4c3c`/`e64dcc4`） |
| 2026-11-25 | 阶段四合并独立只读安全审计：CONDITIONAL PASS；远程执行面 37 项探针通过，发现 1 项 P1（不可信包裹闭合标签逃逸）待修复（报告见 deliverables/reports） |

### 接下来

1. **阶段四 P1 修复**：中和不可信数据包裹的闭合标签（`htmlText.ts`，防 HTML 实体解码逃逸），补回归测试并重跑探针；随后做 PC-BRIDGE 真实 `--allow-lan` 与 iPhone 真机验收，方可给阶段四关门。
2. **PC-BRIDGE 联调**：OpenCode 账户充值后端到端验证；远程审批通道（当前 501）待 OpenCode 提供已验证通道。
3. **夜间修复独立复审**：按 `45f3b59`（A-1/C-1）→ `e8d6366`（B 级）→ `d4b09d7`（软失效）→ `9b26ab8`（治理分层）→ `9f3fbb4`（闭环 e2e）顺序复核，含随机测试顺序验证。
4. **治理启用安全专项**：门禁激活后拒绝引用 memory_records 的 DDL（阻塞项 B-1）；是否把纯 DDL 排除出门禁需独立安全评审。生产治理开关保持关闭，启用按「先装表、后启用」迁移方案。
5. **生产 JKG 陈旧节点清理**：12 个 v1 规则垃圾节点需显式 `POST /sync/reconcile-stale-nodes` 先 dry_run 复核再 apply；旧节点 project_id 元数据需重新 ingest 或回填（G-1 遗留）。
6. **MCE 前端项目绑定**：chatEngine 接入 projectId 与项目选择 UI，再做真机验收（含 JKG 面板与记忆来源面板）。
7. **自动能力生产启用决策**：JKG worker 与 JMR 自动执行均默认关闭，需负责人明确授权后启用。
8. 对话历史搜索，再做会话摘要转记忆候选。
9. 记忆智能化：衰减与价值评估。
10. 安全加固：人员级身份、PII 双授权、局域网暴露面收敛；JMR-06 §19.1 全局预算 env 遮蔽项（文档已注明，代码未改）。

---

## 快速开始

### macOS

```bash
cd JarvisAI
npm install
npx tsc --noEmit
npx expo start --clear
```

iPhone 用相机扫终端二维码，在 Expo Go 中打开。手机与电脑需在同一 Wi-Fi；内网隔离时加 `--tunnel`。

JME 后端（记忆功能需要，Python 3.13）：

```bash
cd jme
python3.13 -m venv .venv
.venv/bin/pip install -r requirements.txt
.venv/bin/pip install -e p0_gate_dist

./scripts/start_macos.sh          # 仅本机 127.0.0.1:8777
./scripts/start_macos.sh --lan    # 绑定 0.0.0.0，供 iPhone 访问
./scripts/start_macos.sh --lan-test  # --lan + 暴露 /api-test 令牌页（受监督真机测试）
./scripts/stop_macos.sh
```

一键启动（Expo LAN + JME 局域网测试，端口已占用则自动跳过）：

```bash
./open-expo-jme.sh                # macOS：新 Terminal 窗口跑 Expo，JME 走 --lan-test
./open-expo-jme.sh --skip-jme     # 只起 Expo；--skip-expo 只起 JME
```

> Windows 对应脚本：`powershell -ExecutionPolicy Bypass -File .\open-expo-jme.ps1`（JME 走防火墙规则，需 UAC 提权）。

在 App「设置 → 长期记忆 · JME」里填写 JME 地址与 Token（Token 在 `jme/data/.jme_token`）。

> 局域网模式只适合可信的家庭网络。不用时请先停止服务。

> Windows：`cd jme && ./.venv/Scripts/python.exe -m app.main`。

> 当前 JME **不会自动建库或迁移**，新环境没有受支持的从零初始化路径，需要沿用已有的数据库文件。不要用 `uvicorn app.main:app`（工厂模式，没有模块级 `app`）。

### JKG Schema 安装（显式，默认只读）

JKG 的表**不会被应用自动创建**。启动、导入模块、API 请求都不会建表；只有显式运行下面这条命令才会写入 DDL。

```bash
cd jme

# 1) 先检查，只读，不写任何东西（默认 mode=inspect）
.venv/bin/python scripts/upgrade_to_jkg.py --db data/jme.db

# 2) 对临时副本演练安装
.venv/bin/python scripts/upgrade_to_jkg.py --db /tmp/jkg-rehearsal.db --mode install

# 3) 对真实库安装：必须同时给出 --allow-real-database 与非空 --approval-ref，否则拒绝执行
#    --backup-dir 非强制，但强烈建议给出（安装器会在写入前生成并校验一份备份）
.venv/bin/python scripts/upgrade_to_jkg.py --db data/jme.db --mode install \
    --allow-real-database --approval-ref <审批编号> \
    --backup-dir ~/JarvisAI-backups
```

判定标准：退出码 0 且输出 `status = INSTALLED`、`statements_executed = 12`、`jme_before == jme_after`，安装后 15 个 JKG 对象齐全，`schema_migrations` 仍为 1..6。重复执行返回 `ALREADY_INSTALLED` 且不写任何语句。半安装或冲突状态一律拒绝，**不会自动修复、不会自动删除**。详见 [`JKG-INT-01-Installer-Runbook.md`](docs/03-功能模块/JKG/JKG-INT-01-Installer-Runbook.md)。

### 测试

```bash
npx jest --runInBand
npx tsc --noEmit

# 后端全量（推荐入口，强制安全门禁；不接受 -k / -m / --ignore / --noconftest）
cd jme
FASTEMBED_CACHE_PATH=$PWD/data/models .venv/bin/python scripts/run_tests.py -rs
```

> 不设 `FASTEMBED_CACHE_PATH` 时，FastEmbed 真实模型用例可能因默认缓存缺模型而跳过，门禁会把任何 skip 判为失败。

---

## 工程约束

- API Key 只进 SecureStore，不进 SQLite、日志、Git。
- 预算不足不静默放行；路由只向低价降级，不自动升价。
- 数据库只 `ALTER` 或新建表，不 drop 重建；JME schema 冻结在 v6。
- 聊天内容不无差别写入长期记忆，必须经过候选、去重与审批。
- JME 是唯一权威记忆库；JMR、JKG、MCE、JPA 是派生模块，不得直接写权威记忆。
- 任何 DDL 只能由显式运维命令触发，不得由启动流程、import 或 API 请求触发。

## 目录

```
app/            Expo Router 页面（对话 / 记忆 / 成本 / 设置）
src/            前端服务、状态、组件
jme/            记忆引擎（FastAPI + SQLite + Qdrant）
jme/scripts/    运维脚本（启动、停止、备份、恢复、JKG Schema 安装器）
pc-bridge/      电脑工作台桥接服务（Python 标准库，转发本机 OpenCode CLI）
tests/          前端测试
docs/           文档（按 00-项目总览 … 10-Agent交接 分组）
deliverables/   历史交付报告与测试证据
```

历史架构规格见 [`docs/JarvisAI-2.0-Authority-Spec.md`](docs/JarvisAI-2.0-Authority-Spec.md) 和 [`docs/spec/`](docs/spec/)。其中冻结决策仍有效，部分状态描述已过时，以本页和代码为准。

---

## 未来开发愿景

> 以下是**长期规划，不是当前状态**。依据《JarvisAI 长期产品战略与技术研发计划书 V1.0》（2026-11-21，全文见 [`docs/08-路线图/JarvisAI-Long-Term-Strategy-and-RD-Plan-V1.0.md`](docs/08-路线图/JarvisAI-Long-Term-Strategy-and-RD-Plan-V1.0.md)）。其中项目大多尚未开始；每个项目启动前都要重新核对代码与文档，并单独出任务书。不预设完成日期。

### 长期目标

把 JarvisAI 做成以用户为中心的**个人 AI 操作系统**，而不只是聊天客户端：长期记忆、跨会话上下文、知识关系、长期认知、智能决策、安全执行、主动智能、多模态与自然语音，并通过标准接口开放记忆中枢。

### 三层结构

| 层 | 模块 |
|---|---|
| 用户交互与应用层 | iOS、Web、Desktop、语音、第三方客户端 |
| 智能能力层 | JAI、JAR、JCP、JPA、JMM、JVA |
| 记忆基础设施层 | JME、JMR、JKG、MCE |

层间通过明确的服务边界协作：客户端不直接操作核心数据库，业务模块不绕过治理层，派生能力不另建与 JME 并列的权威存储。

### 默认开发顺序

| # | 项目 | 定位 | 优先级 |
|---|---|---|---|
| 1 | JKG-INT-02 | 知识图谱服务集成（正式装配、记忆生命周期事件、增量同步、来源有效性） | P0 |
| 2 | JKG-INT-03 | 只读 API 与管理界面 | P0 |
| 3 | JKG-INT-04 | 知识图谱完善（实体规范化、去重合并、规则提取、失效与重建） | P0 |
| 4 | MCE-01 | 跨会话、跨项目长期上下文恢复 | P0 |
| 5 | JME-API-01 | 对外公开 API 统一（REST、OpenAPI、SDK、认证与隔离） | P1 |
| 6 | JME-OPEN-01 | 选择性开源（可独立部署的 Open Memory Engine） | P1 |
| 7 | JAI-01 | 智能中枢：理解、推理、规划、工具调度、结果验证 | P1 |
| 8 | JAR-01 | 安全执行运行时：权限分级、幂等、审计、高风险人工确认 | P1 |
| 9 | JCP-01 | 认知画像：从 JME/JKG 派生，区分事实与推断 | P2 |
| 10 | JPA-01 | 主动智能：观察、建议、授权后执行 | P2 |
| 11 | JMM-01 | 多模态记忆：图片、语音、视频、文档 | P2 |
| 12 | JVA-01 | 实时语音：可打断的连续对话，未来支持唤醒词 | P2 |

优先级表示路线顺序，不代表风险高低，也不代表工期。

> 进度注记（2026-11-25）：路线第一步 1–4（JKG-INT-02~05、MCE-01）已完成代码落地与测试；工具调用（AGENT-TOOLS）与电脑工作台（PC-BRIDGE-01）已落地，为 JAI-01 / JAR-01 的早期雏形，待 P1 修复与真机验收；MCE-01A 前端项目绑定、治理生产启用仍在「接下来」清单；5 及以后尚未开始。

### 阶段重点

- **第一阶段，记忆基础（1–4）**：JME、JMR、JKG、MCE 形成完整、可追溯的长期记忆体系。MCE 的验收场景是：会话 A 产生决策与待办，新建会话 B 无需重述背景即可恢复阶段、决策和下一步；决策被纠正后以新决策为准；遗忘后旧快照与注入不再泄露；不同用户和项目之间无越权。
- **第二阶段，对外 API（5）**：采用**内部接口独立、外部接口标准化**的双轨架构。内部模块继续直接调用内部服务，第三方经独立适配层接入；两侧共享同一套核心引擎、权威数据和 JMR 治理，公开 API 不得成为 JME 的核心依赖。
- **第三阶段，选择性开源（6）**：优先评估开放 API 适配层、数据契约与 SDK；JME/JMR/JKG/MCE 核心评估后开放；JarvisAI 专属业务逻辑、密钥、生产配置与个人数据不开源。许可证与商业策略在 API 阶段后另行决策。
- **第四至九阶段（7–12）**：智能与行动能力。JAI 不绕过 JAR 直接执行；JCP 是派生视图；JPA 的主动提醒不等于主动修改数据；JVA 的语音工具调用同样受 JAR 权限控制。

### 贯穿全程的架构约束

1. JME 是唯一权威记忆存储；JKG、MCE、JCP 均为派生层，不建第二套权威库。
2. JMR 统一负责隐私、权限、治理与审计，任何入口不得绕过。
3. JME v6 Schema 保持冻结，任何 Schema 变更须单独审批。
4. 生产库 DDL、迁移、批量改写、真实环境安装等高风险操作，必须先获用户明确授权，并有备份、回滚和验收方案。
5. 规则提取优先于 LLM 提取；PII 默认不进入知识图谱，凭证类信息一律不得进入。
6. Actor 字符串本身不构成真实身份认证证明。
7. 来自文件、网页、第三方工具和外部 Agent 的内容一律按不可信输入处理。

### 工程质量方向

五级测试（单元、集成、API 契约、安全、端到端）加记忆专项测试（遗忘闭环、跨用户与跨项目隔离、跨会话恢复、来源追踪、备份恢复）；SQLite 使用 Online Backup API 做一致性备份并做恢复演练；逐步引入 OpenTelemetry 且日志不得记录明文凭证与敏感内容；参考 NIST AI RMF 持续评估提示词注入、幻觉与自动化执行风险。

### 进入下一阶段前的退出条件

每个阶段都要经过设计、实现、测试、验收和 Git 交付，不能只以「代码写完」为完成。例如：JKG 阶段要求来源、同步、治理和数据一致性无重大问题；MCE 阶段要求新会话可靠恢复且遗忘同步有效；JAR 阶段要求权限、幂等、审计、取消与高风险确认有效。

### 与「接下来」的关系

上方「接下来」是近期待办。愿景路线第一步（JKG-INT-02~05、MCE-01）的代码已落地，当前重点是夜间修复的独立复审、治理启用安全专项与生产陈旧节点清理；进入 JME-API-01 前仍需先核查计划书 §3.3 列出的历史问题（凭证分类遗漏、安全辅助函数的生产调用链、来源状态展示、安装器未覆盖场景），不假定它们已修复。
