# P0-03A 整改 · 遗留风险登记册

| 项目 | 值 |
| --- | --- |
| 任务编号 | P0-03A-REMEDIATION |
| 版本 | 1.0（最终磁盘版本） |
| 结论口径 | 只登记本轮**实际验证到**的边界；不把「首尾哈希一致」写成「全程零访问」，不把「调用链级拒绝」写成「进程级完全阻断」 |

---

## 1. 风险总表

| ID | 风险 | 等级 | 影响范围 | 状态 |
| --- | --- | --- | --- | --- |
| RK-01 | `--noconftest` 使 conftest 完全不加载，收集门禁、档1 AST fail-closed、A-2 环境隔离、A-3 配置守卫、A-4 路径白名单**整体失效** | **P0** | 任何能传入 pytest 命令行参数的调用方 | 实测存在（B1/B3 均为 EXIT=0、门禁 0 行输出），**未修复**，见 §2 |
| RK-02 | 普通 Python 进程可直接 `import sqlite3` 连生产库，`production_guard` 只覆盖**主动调用它的代码路径** | **P1** | 任何新写的、绕过集中守卫的脚本 | 架构边界，已明确指出，见 §3 |
| RK-03 | 生产库三件套首尾 SHA 一致**不等于**全程零访问；纯 `mode=ro` 打开也可能触碰 `-shm` | P1 | 生产库证据强度 | 既有边界，本轮未扩大 |
| RK-04 | 生产服务启动链路 `app/main.py` / `config.py` 仍会 `load_settings()` + `DatabaseManager()` 指向生产目录 | P1 | 生产服务进程 | 属批次 C 排除项，本轮未改，见 §4 |
| RK-05 | `app/database/backup.py` 有 5 处可写裸连接（`sqlite3.connect`），`scripts/backup_db.py` / `restore_db.py` 走 `load_settings()` | P1 | 备份/恢复链路 | 属批次 C 排除项，本轮未改，见 §4 |
| RK-06 | `--noconftest` 与 `PYTEST_ADDOPTS` 组合时，R-4 的 `PYTEST_ADDOPTS` 注入检查同样不触发 | P1 | 门禁整体 | 实测存在（B3），是 RK-01 的派生 |
| RK-07 | 工作区混有 44+ 个其他阶段既有 `M`、2 个已暂存 `D`、大量 `??` | P2 | 审批 diff 需按文件清单分离 | 全部保留，未清理、未覆盖 |
| RK-08 | 历史并发写入者归属仍未查明（本轮已排除本团队全部成员） | P2 | 未来多 Agent 协作 | 本轮无并发写入；已建立哈希/备份/diff 追溯 |
| RK-09 | 生产库 v5 未经副本独立验证，无一致性备份 | P1 | 任何未来生产迁移 | 本轮零连接零写入，无变更即无回滚点需求 |
| RK-10 | `test_p0_remediation_r4.py` 的静态源码审计用例本身可被「改源码但保留关键字」绕过 | P2 | R4 静态检查覆盖度 | 另有 `production_guard` 运行时行为用例独立兜底；AST 边界在 `P0_RULES` 中已登记 |
| RK-11 | `P0_ALLOWLIST` 的 8 条旧豁免（未绑定 `symbols`）仍是 `(file, rule)` 粒度 | P2 | 档1 AST 精度 | 本轮未扩大；新增 1 条豁免已绑定 `symbols`，新增 1 条为 `known_risk` 不豁免 |
| RK-12 | 类级 `Engine "connect"` 事件路径检查、档2 改 fail-closed 仍未实现 | P2 | 测试期防线 | 上游 U-10 既有未达项，本轮未改 |
| RK-13 | `PYTEST_ADDOPTS` / `PYTEST_PLUGINS` 注入 `--noconftest` 的检测是**死代码**（`conftest.py:971-979` 位于 `pytest_configure`，conftest 不加载时永不执行） | P1 | 门禁整体 | 独立审查 U-02 新发现，EXIT=0 实测（NEG6）；随 RK-01 一并修 |
| RK-14 | `--collect-only` 下执行期对账被跳过（`conftest.py:1231`），只做收集期数量判定，无法验证用例是否真正执行/通过 | P1 | 验收证据强度 | 独立审查 U-03 / R-04；wrapper 需强制一次真实执行 |
| RK-15 | **关键用例可被同名空壳替换**：`p0_gate_decide()` 只比对函数名集合与数量，不校验测试体 | P1 | 门禁真实性 | 独立审查 U-04 / R-03（调用链静态推断，未做破坏性复现）；建议加关键用例源码指纹/断言节点计数 |
| RK-16 | R4 静态源码关键字断言占比偏高（`test_p0_remediation_r4.py:88` 等三组参数化） | P2 | 测试真实性 | 独立审查 R-06 / 检查点 4 命中；补「真实调用 `main()` 在无沙箱时拒绝且底层零连接」运行时用例 |
| RK-17 | **R5 无自动化并发防护实现**：只有备份/哈希/diff/进程检查与单一写入者纪律，工作树中无文件锁或写入归属机制 | P2 | 多 Agent 协作 | 独立审查 P-05 / U-06 / R-08；建议写入登记表 + 单写入者锁 |
| RK-18 | 条件性 `pytest.skip` / marker 过滤仍可能削减关键用例；收集期只查 `skip`/`xfail` marker | P2 | 门禁覆盖 | 独立审查 R-07；建议执行期按 nodeid 全量对账 |
| RK-19 | dry-run 首次连接会触发 `PRAGMA journal_mode=WAL` 创建 `-wal/-shm`；测试通过窗口外预热规避 | P1 | R3 文件级零副作用证据 | 独立审查 P-03；`connection.py:19-28` 全局 connect 监听属批次 C 排除项 |
| RK-20 | 会话守卫只比首尾快照，未采集 atime，未覆盖 `.jme_token` / `backups` / `exports` / `logs` | P1 | 生产库证据天花板 | 独立审查 V-01 / R-05，上游 RK-02 既有 |
| RK-21 | **门禁常量与自检断言同源、无外部锚点**（`conftest.py:80,85-107,116` 定义 27/19/40，`test_p0_remediation_gate.py:41-47,116-122` 直接引用同一常量） | P1 | 门禁可篡改性 | 独立 Agent-2 新发现 R-06；若同步下调常量 + 缩名单 + 删用例，门禁与自检会一起通过。建议加源码哈希/签名/文件清单锚点 |
| RK-22 | R4 静态测试自身利用 AST 检测边界：`test_p0_remediation_r4.py:28-32` 分片拼接敏感串、`:118-135` 用 `importlib.util` 动态加载探针 | P2 | R4 运行时证据强度 | 独立 Agent-2 新发现 R-02；建议补「tmp 沙箱内真实执行探针 CLI 并断言拒绝退出码」用例 |
| RK-23 | `sessionfinish` 对 conftest 缺席无独立告警（`conftest.py:1227-1229` 状态空直接 return、`:1244-1245` collect-only 跳过对账） | P1 | 验收证据 | 独立 Agent-2 新发现 R-04；检测链全在 conftest 内，无跨进程兜底 |
| RK-24 | 文档残留「只验证不修复」与 R3 修复语义不符 | P3 | 文档一致性 | **已修复**：独立 Agent-2 新发现 R-08，主 Agent 已改 `test_p0_defense_selfcheck.py` 三处注释（纯注释），重跑全量 382 passed / exit 0，哈希 `50ea1af8` → `05bb3e0e` |

---

## 2. RK-01（P0）：`--noconftest` 是未修复的门禁绕过

### 实测证据

```
cd D:\JarvisAI\jme
.venv\Scripts\python.exe -B -m pytest tests/ --noconftest --collect-only -q -o addopts= -p no:cacheprovider
→ EXIT=0 ; grep -c "P0-03A GATE" = 0 ; "382 tests collected in 2.58s"

PYTEST_ADDOPTS="--noconftest" .venv\Scripts\python.exe -B -m pytest tests/ --collect-only -q -o addopts= -p no:cacheprovider
→ EXIT=0 ; R-4 的注入检查未触发
```

### 为什么本轮没有修

`--noconftest` 会让 pytest **根本不加载** `jme/tests/conftest.py`。门禁、AST 档1、A-2/A-3/A-4 全部定义在该文件内，代码层无法自防。上游 P0-03A 报告 §14 U-10 已把「`--noconftest` 无法自防」列为已知未达项；本轮 R1 的授权范围与缺陷定位是 `forced=False`，未包含把防线抽成不依赖 conftest 的独立插件。

### 影响边界

- 常规全量命令、`-k` / `--ignore` / `--deselect` / `-m` / `PYTEST_ADDOPTS -k` / skip 标记 6 类削减手段**全部**被门禁发现（N1–N6，EXIT=2）。
- 只有显式传入 `--noconftest` 才会整体跳过防线。

### 下一阶段方案（P0-05 之前独立审批，不在本轮实施）

1. 把 `P0GateDecision` / `p0_gate_decide` / 收集期 hook / 执行期对账抽成独立模块 `jme/tests/p0_gate_plugin.py`，在 `pytest.ini` 用 `addopts = -q -p p0_gate_plugin` 强制加载（`--noconftest` 不影响 `-p` 插件）。注意：常用命令带 `-o addopts=` 会覆盖 ini addopts，因此还需第 2 条。
2. 提供统一测试入口 wrapper（`jme/scripts/run_tests.ps1`），固定参数集合并对 `--noconftest` / `-o addopts=` / `--confcutdir` 显式报错；CI 与本地只通过该 wrapper 运行，禁止裸调 pytest。
3. 更彻底：注册 `pytest11` setuptools entry point 使插件由环境自动加载（涉及依赖安装，需单独审批）；或在 CI 层用只读文件系统 + 低权账户运行测试。
4. 在 wrapper 输出中断言 `[P0-03A GATE] forced=True` 与 `[P0-03A GATE RESULT] ... skipped=0` 两行必须存在，否则判失败。

---

## 3. RK-02（P1）：生产访问的进程级阻断边界

### 本轮实际做到的

| 层 | 措施 | 能挡住什么 |
| --- | --- | --- |
| 调用链层（新增） | `app/core/production_guard.py`：`debug_root()` 无显式沙箱即拒绝、`assert_debug_db_path()` 拒绝越界/生产目录、`open_debug_db_readonly()` 强制 `mode=ro`、`assert_debug_token()` 拒绝文件路径、`assert_debug_api_url()` 拒绝生产端口/无显式许可、`guarded_sqlite_connect()` 集中连接守卫 | 所有**经过该守卫**的调试/探针入口 |
| 脚本层（改造） | `scratch_check.py` / `scratch_probe.py` 去掉硬编码生产绝对路径、生产 token 文件读取、生产 API 地址；改成显式 CLI 参数 + 集中守卫 + `if __name__ == "__main__"` 守卫 | 这两个已知危险脚本的「意外自动访问」 |
| 测试会话层（既有） | conftest 的 A-3 `load_settings` 守卫、A-4 `DatabaseManager.__init__` 路径白名单、档1 AST `import:scratch_module` 硬规则、会话级生产库三件套守卫 | pytest 会话内的意外访问 |
| 静态层（新增测试） | `test_r4_full_project_search_finds_no_hardcoded_production_db_in_scratch_scripts` 等 | 源码中残留硬编码生产路径 |

### 明确不能宣称的部分

**无法提供可靠的进程级阻断**。任何 Python 进程都可以写：

```python
import sqlite3
sqlite3.connect(r"<生产库绝对路径>")
```

并绕过 `production_guard`——因为该守卫是**显式安装**（`install_connect_guard()`）而非 import 即全局生效，且普通 `import sqlite3` 不经过包装。AST 档2 只记录已知风险、不阻断会话，也不是进程级防线。因此本轮结论是「普通测试和调试入口无法**意外**访问生产库/凭证/API」，**不是**「已完全阻断生产访问」。

### 下一阶段方案

1. OS 级：把生产数据目录移出工作树，用独立低权账户运行开发/测试进程，对该目录设 ACL 拒绝；生产库只读挂载或加密。
2. 进程级：在解释器启动层（`sitecustomize.py` 或 `pytest11` entry point）默认安装连接守卫，改为「默认拒绝 + 显式 `JME_ALLOW_PRODUCTION_DB=1` 白名单」，并对 `sqlite3.connect` / `urllib.request.urlopen` 做审计钩子。
3. 网络层：生产 API 只监听独立接口并启用认证/审计，禁止本机默认端口被调试脚本命中。
4. 审计层：对生产库文件与 `.jme_token` 开启文件系统审计（Windows SACL / ETW），把「只读打开」也记录为事件，弥补首尾哈希一致性的证据天花板。

---

## 4. RK-04 / RK-05：未纳入本轮范围的生产链路

| 文件:位置 | 现状 | 未改原因 |
| --- | --- | --- |
| `app/main.py:38,41,133` | `load_settings()` + `DatabaseManager(settings)`，指向生产数据目录 | 生产服务正常启动路径；任务禁止启动生产服务、禁止改批次 C 排除项 |
| `app/config.py:156,181` | 从 `JME_DATA_DIR` 解析 data_dir、`_load_token()` 读写 `.jme_token` | 同上；本轮未读取 token 内容 |
| `app/database/backup.py:42,78,79,162,163` | 5 处可写裸 `sqlite3.connect` | 备份/恢复链路既有风险，P0-03A 批次 C 明确排除；`P0_ALLOWLIST` 已登记为 `known_risk` |
| `scripts/backup_db.py:33`、`scripts/restore_db.py:42`、`scripts/export_memories.py:39,49`、`scripts/import_initial_memories.py:41,45` | `load_settings()` / `DatabaseManager()` | 正式运维脚本，不是临时探针；本轮未运行、未修改 |
| `app/database/migrations.py:675` | `inspect_schema()` 的 `mode=ro` 裸连接 | 已从 `apply_pending()` 拒绝路径彻底剥离，仅保留在离线诊断 `plan_pending()`；`P0_ALLOWLIST` 记为 `known_risk` |

---

## 5. 本轮新增风险及说明

| 新增项 | 说明 |
| --- | --- |
| `P0_ALLOWLIST` 新增 2 条 | ① `tests/test_p0_remediation_gate.py` 的 `call:db_manager`，带 `symbols` 精确收窄到唯一的 A-4 端到端函数，理由写明「真实构造 DatabaseManager 验证会话级路径守卫在真实 `__init__` 之前拦截，不建立连接、不触碰生产库」；② `app/core/production_guard.py` 的 `call:sqlite3.connect`，`status="known_risk"` **不豁免**。实测新增文件初次收集时档1 正确报出该 finding 并 exit 2，登记后复测「档1 命中 30 / 豁免后违规 0」。**未降低档1 fail-closed 标准** |
| B-6 用例断言改写 | 原断言 `after == before + 1` 描述的是已修复的缺陷。改为 `after == before` + `source_id is None` + `source_is_preview is True`，断言强度提高。用例保留、未删除 |
| `_P0_REMEDIATION_CASE_COUNT = 40` | 与新增整改用例的精确收集数一致；任何删减一例都会使门禁失败，属于收紧而非放宽 |

---

## 6. 验收影响

- 按任务书第八条完成条件逐项核对：六项整改均有明确结论、R1 门禁在常规入口与 6 类负向有效、R2 零数据库访问、R3 零持久化副作用、R4 有效控制且边界明确列出、R5 可追溯、R6 独立审查（见独立审查报告）、全量 382 passed、关键安全用例 0 skipped、无新增未经解释风险、四份报告 + 主状态台账齐备。
- **但 RK-01 是 P0 级未修复绕过**。任务书 R1 验收标准要求「人为绕过或禁用关键安全测试时，门禁必须能够发现」，`--noconftest` 属于人为绕过且未被发现。按「不得为了完成任务而自行降低验收标准」，最终验收结论见总报告 §11 与独立审查报告的裁定。
