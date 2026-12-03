# JMR-JKG-AUDIT-FIX-01 独立复审报告

- 复审日期：2026-11-20
- 复审性质：**只读、独立复审**。复审者没有参与 `d012230` 的修复；本报告不宣布修复者自检有效，最终判定以本报告为准。
- 被复审提交：`d012230621c8ff10d571972eb99e03ad937d28f3`（`fix: JMR-JKG-AUDIT-FIX-01 address audit B-1 and B-3, document B-2 and C-1..C-3`）
- 基线：`7f813cd94b57f4c886e6cdc634b45605a9a9bc67`（`docs: finalize the sync report commit table`）
- 复审依据：`docs/04-开发记录/JMR/JMR-JKG-AUDIT-FIX-01-Re-Review-Brief.md`、`deliverables/reports/JMR-06-08-JKG-CORE-01-INDEPENDENT-AUDIT.md`、修复提交的实际代码与测试
- 复审结论：**有条件通过**。B-1、B-2、B-3、C-2、C-3 **关闭**；**C-1 未关闭**——新增的 §19.1 容器路径来源表有 4 行与真实容器路径不符（新发现 N-1，B 级）。无 A 级阻断项。

---

## 0. 独立性声明

1. 本会话没有参与 `d012230` 的代码、测试或文档编写；没有参与修复方案的讨论或实施。
2. 复审期间没有修改任何项目源码、配置、测试、数据库或文档；唯一写入的项目内文件是本报告 `deliverables/reports/JMR-JKG-AUDIT-FIX-01-RE-REVIEW.md`。
3. 没有执行任何 git 写操作（`add` / `commit` / `push` / `reset` / `clean` / `checkout` / `stash` 均未执行），没有部署，没有连接生产数据库，没有读取 token、密钥或数据库内容。
4. 所有探针位于项目树外 `D:/audit_probe_tmp/`，只读调用应用代码；B-3 探针使用系统临时目录下的独立 SQLite 文件，不连接 `jme/data/jme.db`。
5. 修复者的自检报告 `deliverables/reports/JMR-JKG-AUDIT-FIX-01-VERIFICATION-REPORT.md` 已阅读，但只作为待核对对象，不作为证据来源；本报告的当前基线数字均来自本次独立复跑，历史 1546 / 1545 数字按 JMR-08 文档时点引用。

---

## 1. 基线与环境

### 1.1 Git 基线

| 项 | 值 |
|---|---|
| 分支 | `main` |
| 复审时 `HEAD` | `d012230621c8ff10d571972eb99e03ad937d28f3` |
| `origin/main` | `d012230621c8ff10d571972eb99e03ad937d28f3` |
| `d012230^` | `7f813cd94b57f4c886e6cdc634b45605a9a9bc67` |
| `7f813cd..origin/main` | 仅 `d012230` 一个提交 |
| `git rev-list --left-right --count origin/main...HEAD` | `0 0` |
| `git status -sb` 首行 | `## main...origin/main`（无 ahead/behind） |
| 被审路径 `jme/app/jmr`、`jme/app/jkg`、`jme/app/core` | `git status --porcelain` 无条目 |

工作区存在其他 Agent 的未提交 `docs/` 修改、一个已暂存的 `DEVELOPMENT-HANDOFF` 重命名、未跟踪的 `.opencode/`、`docs/04-开发记录/JARVIS-HANDOFF-CLEANUP-01/`，以及修复者的未跟踪自检报告。这些都不在 `d012230` 的提交清单里，本次复审没有触碰。

### 1.2 环境

| 项 | 值 |
|---|---|
| 平台 | Windows（PowerShell） |
| 后端解释器 | `D:\JarvisAI\jme\.venv\Scripts\python.exe`（CPython 3.13.14） |
| 应用根 | `D:\JarvisAI\jme`（每个探针打印 `app.__file__ = D:\JarvisAI\jme\app\__init__.py`） |
| 探针目录 | `D:/audit_probe_tmp/`（项目树外） |
| 完整套件 | `FASTEMBED_CACHE_PATH=D:/JarvisAI/jme/data/models` + `jme/scripts/run_tests.py -rs` |
| 门禁 | 完整套件强制；未使用 `-k`、`-m`、`--ignore`、`--noconftest` 或单文件运行 |

### 1.3 本次使用的探针

| 探针 | 用途 |
|---|---|
| `probe_rereview_b1.py` | B-1 目标形态、分隔符、中文/英文/全角/零宽、误报样本、核心门对比、值泄漏 |
| `probe_rereview_separators.py` | B-1 残留中文分隔符（`改为` / `改成` / `已改为` 等） |
| `probe_rereview_b3.py` | B-3 `list_nodes` 状态、分页/过滤、共享来源、未知来源、`_memory_statuses` 调用次数 |
| `probe_rereview_c1.py` | C-1 容器路径与 `from_sources` 的来源组合矩阵 |
| `scan_commit_secrets.py` | `d012230` 新增行的凭证/PII 形态扫描（含正控） |
| `pytest_full.log` | 完整套件输出留档 |

### 1.4 结论摘要

| 编号 | 结论 | 一句话理由 |
|---|---|---|
| B-1 | **关闭** | `_classify` 已取并集；审计所指的无分隔符凭证全部 DENY；`original_text` 路径有效；核心门未改动。已知误报与英文/`改为` 残留边界见 N-3、N-6。 |
| B-2 | **关闭** | 4 个辅助函数确实没有生产调用方；4 处 logger 不携带正文；无网络/模型 SDK 导入；开发报告 §12 事实准确。 |
| B-3 | **关闭** | `list_nodes` 每个条目都带来源状态且不隐藏；分页/过滤/排序不变；哨兵语义正确；5 个测试通过真实读路径构造遗忘来源。 |
| C-1 | **未关闭** | §19.1 表的 `task_token_limit`、`task_call_limit`、`rate_limit_per_minute` 与 `task_budget_cny` 兜底行与真实容器路径不符（实际固定为 0，`JME_P1_*` 不生效）；N-1，B 级。 |
| C-2 | **关闭** | `should_govern()`、`_budget_view`、`_evaluate_checks` 与 §19.2 一致；3 个特征测试断言真实行为；零预算不拒绝已被明确记录为待负责人裁定的策略选择。 |
| C-3 | **关闭** | 独立复跑 1573 collected / 1573 passed / 0 failed / 0 skipped，GATE exit 0；自检的 1572+1 与任务书要求的缓存配置不一致（N-7）。 |

---

## 2. 逐项复审

### 2.1 B-1（凭证分类漏判）

**结论：关闭。**

#### 2.1.1 代码核对

`jme/app/jmr/sensitive.py:187-200` 的 `_classify` 现在是：

```python
cred_hits = scan_credentials(text, exact_tokens=exact_tokens)
credentials = {hit.category for hit in cred_hits}
_, tolerant_credentials, pii = classify_candidate(text)
credentials.update(tolerant_credentials)
return sorted(credentials), sorted(pii)
```

`classify_candidate` 的返回值确为 `(blocked: bool, credential_categories, pii_categories)`（`jme/app/core/security_gate.py:270-287`）。修复报告 §2 对任务书示例 `cred_extra, _, pii = classify_candidate(text)` 的纠正属实：按该示例解包会把 `True` 当作类别集合，随后 `set(True)` 抛 `TypeError`，`evaluate` 的 fail-closed 异常分支会把所有文本判为 `DENY/DETECTION_FAILED`。当前解包方式正确。

#### 2.1.2 目标形态与扩展矩阵（独立探针）

探针 `probe_rereview_b1.py` 的输出（节选；`gate` 为 `assert_writable`）：

| 样本 | JMR `evaluate` | 核心门 `assert_writable` | 凭证类别 |
|---|---|---|---|
| `密码 hunter2` | **DENY / CREDENTIAL** | PASS | `password_cn_tolerant` |
| `口令 abc12345` | **DENY / CREDENTIAL** | PASS | `password_cn_tolerant` |
| `passcode SynthTolerant9` | **DENY / CREDENTIAL** | PASS | `password_cn_tolerant` |
| `ｐａｓｓｃｏｄｅ SynthTolerant9` | **DENY / CREDENTIAL** | PASS | `password_cn_tolerant` |
| `验证码请注意查收短信里面的内容是 778899` | **DENY / CREDENTIAL** | PASS | `verification_code_tolerant` |
| `密码是 hunter2` | **DENY / CREDENTIAL** | BLOCK | `password_cn` + `password_cn_tolerant` |
| `密码：hunter2` / `密码:hunter2` / `密码=hunter2` | **DENY / CREDENTIAL** | BLOCK | `password_cn` + `password_cn_tolerant` |
| `口令为hunter2` | **DENY / CREDENTIAL** | BLOCK | `password_cn` + `password_cn_tolerant` |
| `通行码 abc12345` | **DENY / CREDENTIAL** | PASS | `password_cn_tolerant` |
| `pwd: hunter2` | **DENY / CREDENTIAL** | BLOCK | `credential_assignment` |

审计原发现的两条输入（`密码 hunter2`、`口令 abc12345`）已由 ALLOW 变为 DENY。`密码 [REDACTED]` + `original_text="密码 hunter2"` 仍为 `DENY/CREDENTIAL`；不带 `original_text` 时为 `ALLOW`，符合函数语义。`联系方式 13800138000，密码 hunter2` 仍为凭证级 DENY，PII 类别同时保留；中英文注入样本与凭证混合时仍为凭证级 DENY，注入不能降级。对 `to_dict()`、`repr()`、`str()` 搜索样本值，`hunter2`、`abc12345`、`SynthTolerant9`、`778899` 均未出现。

类别超集检查：对全部 57 个样本逐条比较 `set(classify_candidate(text)[1]) <= set(evaluate(text).credential_categories)`，**0 个不匹配**。这与实现上的并集一致。

#### 2.1.3 仍然 ALLOW 的形态（已披露边界）

| 样本 | 结果 |
|---|---|
| `password hunter2`、`my password is hunter2`、`the password is hunter2` | ALLOW / 核心门 PASS |
| `password：hunter2`、`ｐａｓｓｗｏｒｄ: hunter2`、`ｐａｓｓｗｏｒｄ：hunter2` | ALLOW / 核心门 PASS |
| `pin 4821`、`my pin is 4821` | ALLOW / 核心门 PASS |
| `密\u200b码 hunter2`、`pass\u200bcode SynthTolerant9` | ALLOW / 核心门 PASS |
| `密码 改为 hunter2`、`密码改为hunter2` | ALLOW / 核心门 PASS |
| `密码已经改成hunter2`、`密码已改为hunter2` | ALLOW / 核心门 PASS |

前四类与审计 §6.4 已披露的规则层边界同源，不是本次回归；`password hunter2` 在修复前也是 ALLOW。`密码改成hunter2`、`密码设为hunter2`、`密码设置为hunter2` 已被宽容规则捕获，只有 `改为` / `已改为` / `已经改成` 等自然语序仍未覆盖（见 N-6，C 级）。因此 B-1 应表述为“审计所指的中文无分隔符形态已修复”，不能表述为“凭证漏判已全部修复”。

#### 2.1.4 误报面（独立构造）

修复报告 §3.3 只列了 `密码 policy 已更新`、`我用密码manager`、`Use a passcode lock on your phone` 三种。我另外构造的 19 条普通文本均被误报为 `DENY/CREDENTIAL/password_cn_tolerant`，例如：

```text
密码 hash 使用 bcrypt
密码 rotation 每季度一次
密码 vault 已同步
口令 policy 已更新
密码 reset 邮件已发送
passcode lock 已开启
密码 2024 年度报告
密码 maxlength 64
密码 placeholder 是请输入密码
密码 autocomplete=new-password
Passcode Required
密码 SHA256 哈希存储
密码 bcrypt 哈希
密码 expired，请重新设置
密码 updated successfully
输入密码 incorrect
```

以下普通文本仍为 ALLOW：`密码学`、`密码管理器`、`修改密码功能`、`密码强度`、`忘记密码流程`、`密码字段用于登录`、`密码强度至少八位`、`密码 abc`、`password reset 邮件已发送`、`password policy`、`password manager`、`我的 password manager 是 1Password`、`验证码有效期 5 分钟`、通用技术笔记。

根因是 `jme/app/core/sensitive.py:77-81` 的宽容规则：`密码`/`口令`/`通行码`/`passcode` 后紧跟任意 4 位以上拉丁字母或数字即命中，不要求口令片段含数字或混合字符类。我的判断：

- 在 **JMR 层**，这是可接受的失败关闭取舍：误报只丢弃一条派生提案并记 DENIED 审计，用户原始记忆不受影响；漏判则会放大已有凭证泄露。修复报告 §3.3 已披露这一类形态，方向诚实。
- 在 **核心写入门**，现在不扩展是站得住的：同样的规则会误报 `密码 maxlength 64`、`密码 placeholder`、`密码 SHA256` 等正常技术文本，而核心门位于每次正式记忆写入路径，误报会直接拒绝用户记忆。修复报告 §7 要求先在真实数据上做只读计数、再决定是否收紧，顺序合理。
- 代价是：`密码 hunter2` 仍能通过核心门落库，JMR 层只是阻止其进入派生提案。该缺口应继续保留在审计跟踪中，不能视为已解决。

#### 2.1.5 调用方与测试

生产调用方：

- `jme/app/jmr/service.py:678-682`：`emit` 对 content、summary、review_texts 调 `evaluate_privacy`；非 ALLOW 记 DENIED 审计并跳过写入。
- `jme/app/jmr/bridge.py:297-299`：review 入口对 actor、reason、corrected_content 再评估；`bridge.py:381-383` 对提案所有正文列再评估。
- `jme/app/jmr/cost_policy.py:441-453`：把 `PrivacyDecision` 映射为成本策略状态，CREDENTIAL/DENY → DENY。

这些调用方传入的都是当前文本，未依赖 `original_text`；新判定只会让更多内容被拒绝，不会让原本 DENY 的内容变 ALLOW，未发现行为回退。`original_text` 与 `exact_tokens` 目前没有生产调用方（见 N-4，C 级提示，不是本次回归）。

测试：`jme/tests/test_jmr_privacy.py:161-241` 的新增 19 个用例（5 个目标样本参数化 + 1 个严格规则回归 + 1 个 original_text + 1 个 PII/注入降级 + 10 个普通文本参数化 + 1 个超集断言）。断言覆盖决定值、级别、原因码、`required_grants == ()`、`may_auto_proceed is False`，并用 `_no_value_leaks` 检查响应渲染。全量套件中全部执行并通过。`test_jmr_credential_categories_are_never_weaker_than_the_gate_classifier` 用 7 个样本断言集合包含；它是真实断言（删掉并集会对样本失败），但样本范围窄，不是穷举证明。

**核心门未改动**：`git diff 7f813cd..d012230 -- jme/app/core` 输出为空；探针确认 `密码 hunter2` / `口令 abc12345` / `passcode SynthTolerant9` 仍 PASS 核心门，`密码是 hunter2` 仍 BLOCK。

---

### 2.2 B-2（未接线的辅助函数）

**结论：关闭。**

#### 2.2.1 调用方搜索

对 `jme/` 下非测试、非 `.venv`、非 `__pycache__` 的全部 `.py` 搜索 `redact_for_log`、`wrap_untrusted`、`build_prompt_segments`、`audit_detail`，命中只有 `jme/app/jmr/sensitive.py` 自身的定义与内部互调：

- `wrap_untrusted` 定义在 `sensitive.py:291`，只被 `build_prompt_segments`（300-306）调用；
- `redact_for_log` 定义在 `sensitive.py:323`，只被自身递归与 `audit_detail` 调用；
- `audit_detail` 定义在 `sensitive.py:370`，只调用 `redact_for_log`；
- 测试文件 `jme/tests/test_jmr_privacy.py` 另有导入与用例。

没有生产调用方。`safe_error_message` 例外，它在 `jme/app/jmr/service.py:89` 导入，并在任务失败路径 `service.py:1168` 使用（且传入 `exact_tokens=self._exact_tokens()`）。

#### 2.2.2 日志与网络/模型导入

`jme/app/jmr/` 内共 4 处 logger 调用：

| 文件:行 | 调用 | 格式化参数 |
|---|---|---|
| `cost_governance.py:2181` | `logger.exception("cost admission failed for task=%s", task_id)` | task id |
| `cost_governance.py:2254` | `logger.exception("cost settlement failed for task=%s reservation=%s; ...", task_id, reservation_id)` | task id、reservation id |
| `cost_governance.py:2300` | `logger.exception("cost denial could not update task=%s", task_id)` | task id |
| `auto_execute_runner.py:99` | `logger.info("auto review skipped proposal=%s rule=%s code=%s", ...)` | proposal id、规则名、错误码 |

格式化参数不含记忆正文；3 处 `logger.exception` 会附带异常回溯与异常消息。逐处查看上下文，异常来自成本状态读写、预算记账与 `CostInputError`，没有发现正文进入异常消息；但修复报告已明确承认没有对异常消息做穷举审计，这一条仍是已知边界。

对 `jme/app/jmr/` 搜索 `httpx`、`requests`、`urllib`、`openai`、`anthropic`、`aiohttp`、`socket`、`http.client` 的导入，结果为 0；没有在线模型调用，因此 `wrap_untrusted` / `build_prompt_segments` 没有使用场景。`audit_detail` 也无必要接入：现有审计路径使用 `PrivacyDecision.to_dict()`（只含类别与原因码），不携带正文。

#### 2.2.3 JMR-07 开发报告 §12 事实核对

| §12 声明 | 核对结果 |
|---|---|
| `service.py` 导入 `evaluate` / `combine` / `safe_error_message` | 属实（`service.py:87-89`） |
| `bridge.py` 导入 `combine` / `evaluate` | 属实（`bridge.py:45-46`） |
| `cost_policy.py` 引用决策常量与 `PrivacyDecision` | 属实（`cost_policy.py:65-71`、`441-453`） |
| `container.py` 装配 JMR 服务 | 属实（`container.py:199-226`） |
| `app/api/routes/jmr_auto_execute.py` 存在 | 属实；`GET /auto-execute`、`POST /auto-execute`、`POST /auto-execute/run` 存在，`main.py:198` 注册路由 |

§7-5（第 131 行）与 §10（第 151 行）的原文保留并标注“已过期”，指向新增 §12（第 159 行起），更正方式合适。

#### 2.2.4 “不接线”的判断

合理：没有真实 LLM 调用链或携带正文的日志链，强行接线只会制造没有被任何路径验证过的调用点。残余风险是 3 处 `logger.exception` 的异常消息未穷举审计；这已写入 §12，应在首次在线模型调用或携带正文的日志出现时重新评估。

---

### 2.3 B-3（`list_nodes` 来源状态）

**结论：关闭。**

#### 2.3.1 实现核对

`jme/app/jkg/query.py:100-147` 的 `list_nodes` 在仓库查询后执行：

```python
statuses = self._memory_statuses(node.source_memory_id for node in rows)
items = [
    node_payload(node, source_memory_status=statuses.get(node.source_memory_id))
    for node in rows
]
```

- 每个条目都带 `source_memory_status` 与 `source_memory_valid`。
- 节点没有被隐藏；`total` 来自仓库查询，`limit`/`offset` 原样返回，`entity_type`、`query`、排序路径未改。
- `get_node`（`query.py:87-98`）使用同一个 `_memory_status`，列表与单条读取语义一致。

哨兵语义：`jme/app/jkg/serialization.py:18` 定义 `_NOT_LOOKED_UP = object()`；`node_payload`（21-42）仅在 `source_memory_status is _NOT_LOOKED_UP` 时省略两个键；显式传 `None` 时写入 `source_memory_status=None`、`source_memory_valid=False`。这修正了原先“查过但记忆行不存在”被当成“没查”的问题。

#### 2.3.2 全部调用方

`node_payload` 的调用方（`aft_callgraph`）：

| 调用方 | 是否传 `source_memory_status` | 输出是否变化 |
|---|---|---|
| `JkgQueryService.get_node`（`query.py:95`） | 是 | 否 |
| `JkgQueryService.list_nodes`（`query.py:136`） | 是（本次新增） | 新增两个键 |
| `JkgQueryService.neighbors`（`query.py:306`） | 是 | 否 |
| `JkgService.upsert_node`（`service.py:179,199,206`） | 是 | 否 |
| `jme/tests/test_jkg_core.py:780` | 否（唯一依赖默认值） | 测试哨兵语义 |

所有生产调用方都显式传入状态，哨兵没有改变它们的输出。探针确认 `upsert_node` 返回已存在节点时也带 `DELETED / False`。

#### 2.3.3 独立探针结果

探针 `probe_rereview_b3.py` 建立 3 个节点（Alice 使用活跃来源；Bob 与 JarvisAI 共享同一遗忘来源），通过 `lifecycle.forget(..., confirm=True)` 遗忘来源，**不调用** `sync_memory`，然后只读 `list_nodes`：

```text
list_nodes total = 3 limit = 50 offset = 0
_memory_status calls during one list_nodes = 2
unique source ids in page = 2
  Alice | status= ACTIVE | valid= True | has_both= True
  Bob | status= DELETED | valid= False | has_both= True
  JarvisAI | status= DELETED | valid= False | has_both= True

get_node consistency:
  Alice ACTIVE True | match= True
  Bob DELETED False | match= True
  JarvisAI DELETED False | match= True

entity_type filter + paging:
  PERSON total= 2 items= [('Alice', True), ('Bob', False)]
  page1 total= 3 items= ['Alice']
  page2 total= 3 items= ['Bob']

upsert existing node after forget:
  Bob status= DELETED valid= False

unknown source (monkeypatched read):
  status= None valid= False
```

`test_jkg_core.py:696-789` 的 5 个测试确实使用 `lifecycle.forget`，不调用 `sync_memory`，覆盖“遗忘后列表”“过滤与分页”“共享来源”“未知来源”“哨兵语义”；全量套件中全部通过。

#### 2.3.4 “标注不隐藏”的判断

可接受。审计 B-3 的原意是“调用方无法区分有效与残留节点”；现在每个条目都带显式状态，调用方可以自行过滤，同时 `total`、分页与既有键都保持不变。若直接隐藏，`total` 与分页会与实际可见条数脱节，且会静默改变既有调用方看到的结果，属于更大的行为变更。把“是否隐藏”留给产品负责人是合理选择。

#### 2.3.5 性能注记

`_memory_statuses`（`query.py:65-70`）不是一次数据库批量查询，而是按唯一 memory id 去重的循环：每个唯一 id 调用一次 `_memory_status`，后者通过 `ReadOnlyProjection.read_memory` 单独打开只读连接查询。探针中 3 个节点、2 个唯一来源 → 2 次 `_memory_status` 调用。列表页上限 100，因此最坏情况下一次 `list_nodes` 会新增最多 100 次单行读取；这是性能问题，不是正确性问题，且 `_edge_payloads` 早已使用同一 helper。修复报告与提交消息把它称为“批量查询”，措辞不准确（见 N-2，C 级建议）。

---

### 2.4 C-1（两套成本环境变量）

**结论：未关闭。**

#### 2.4.1 正确的部分

`jme/app/jmr/cost_governance.py:387-541` 的 `from_sources` 使用：

- `env = cls.from_env()`；
- `governor_config = getattr(governor, "config", None)`；
- `pick(name, default, env_names=())`：如果显式设置了 `env_names` 中的环境变量，直接返回 `default`（即 `from_env` 的值）；否则按 `jmr_config → governor_config → settings` 的顺序取第一个有该属性的对象（`pick` 在 414-424 行）。

独立探针 `probe_rereview_c1.py` 在“真实容器形态”下（`CostGovernor(None, settings)`，未传 `config`）确认：

| 字段 | 容器路径，只设 `JME_JMR_COST_*` | 判定 |
|---|---|---|
| `daily_budget_cny` | 11.0 | 正确（`JME_JMR_COST_DAILY_BUDGET_CNY` 覆盖） |
| `monthly_budget_cny` | 12.0 | 正确 |
| `task_budget_cny` | 15.0 | 正确（COST 覆盖生效） |
| `run_budget_cny` | 16.0 | 正确 |
| `max_single_call_cny` | 13.0 | 正确 |
| `expected_cost_cny` | 14.0 | 正确 |

这 6 个字段与 §19.1 表一致。`breaker_threshold` 行也正确：容器形态下 `JME_JMR_BREAKER_THRESHOLD=5`、`JME_P1_BREAKER_THRESHOLD=25`、`JME_JMR_COST_BREAKER_THRESHOLD=96`，实际取 **5**。原因是 `JMRConfig` 总带 `breaker_threshold` 属性（`jme/app/jmr/config.py:89`，`from_env` 读 `JME_JMR_BREAKER_THRESHOLD`，`config.py:149`），`pick` 先命中 `jmr_config`；只设 `JME_P1_BREAKER_THRESHOLD=25` 时实际仍为 3（默认值），P1 不生效。`expected_tokens` 取 `JME_JMR_EXPECTED_TOKENS`（`config.py:144`）；`global_budget_cny` 与单价取 `Settings` 的 `JME_LLM_*`（`app/config.py:85-87,228-230`），均与文档一致。

#### 2.4.2 错误的部分（新发现 N-1）

真实容器路径是：

- `jme/app/container.py:214-221`：`service = build_jmr_service(manager, config=JMRConfig.from_env())`，然后 `CostGovernanceConfig.from_sources(self.settings, jmr_config=service.config, governor=getattr(service, "cost_governor", None))`；
- `jme/app/jmr/service.py:152-168` 的 `JMRService.build` 把 `cost_governor` 构造为 `CostGovernor(manager, manager.settings)`，**没有传 config**；
- `jme/app/governance/cost_governor.py:52-55` 因此使用 `GovernanceConfig()` 的**默认值**，而不是 `GovernanceConfig.from_env()`；
- 全仓搜索确认 `GovernanceConfig.from_env()` 在 JMR 容器路径上没有调用方（只有 `app/governance/__init__.py:96` 的 `build_governance` 通过 `from_settings` 使用，与 JMR 服务是两条路径）；`CostGovernor.config` 也没有任何运行期赋值。

我用真实形态重跑（`CostGovernor(None, settings)` + `JMRConfig.from_env()` + `Settings`）：

| 场景 | `task_budget_cny` | `task_token_limit` | `task_call_limit` | `rate_limit_per_minute` | `breaker_threshold` |
|---|---:|---:|---:|---:|---:|
| 只设 `JME_P1_TASK_BUDGET_CNY=21`、`JME_P1_TASK_TOKEN_LIMIT=22`、`JME_P1_TASK_CALL_LIMIT=23`、`JME_P1_RATE_LIMIT_PER_MINUTE=24`，另设 JMR/LLM 变量 | **0.0** | **0** | **0** | **0** | 5（JMR 变量） |
| 只设 `JME_JMR_COST_TASK_BUDGET_CNY=15` 等 COST 变量 | **15.0** | **0** | **0** | **0** | 3（默认） |
| 所有来源都存在（COST + P1 + JMR + LLM） | **15.0** | **0** | **0** | **0** | 5（JMR 变量） |

因此 `docs/03-功能模块/JMR/JMR-06-Cost-Governance-Development-Report.md` §19.1 的以下 4 行与真实行为不符：

| 行 | 文档写法 | 实际容器路径 |
|---|---|---|
| `task_budget_cny` 兜底（第 732 行） | `JME_JMR_COST_TASK_BUDGET_CNY` → `JME_P1_TASK_BUDGET_CNY` | 无 COST 覆盖时为 `0.0`；`JME_P1_TASK_BUDGET_CNY` 不生效 |
| `task_token_limit`（第 734 行） | `JME_P1_TASK_TOKEN_LIMIT` | `0`；`JME_P1_*` 与 `JME_JMR_COST_*` 都不生效 |
| `task_call_limit`（第 735 行） | `JME_P1_TASK_CALL_LIMIT` | `0`；同上 |
| `rate_limit_per_minute`（第 736 行） | `JME_P1_RATE_LIMIT_PER_MINUTE` | `0`；同上 |

§19.1 的运维规则第 2 条（第 746 行）“单任务 token 上限、单任务调用数上限、每分钟限流：只能用 `JME_P1_*`”也随之错误：当前容器路径这三项根本配置不了，固定为 0。只配置 `JME_P1_TASK_TOKEN_LIMIT` 等变量不会报错，也不会生效；这与原审计 C-1 关心的“静默失效”是同一类问题，只是这次被新的错误表格掩盖了。

文档第 724 行说明了错误来源：它声称探测时“直接构造 `Settings`、`GovernanceConfig.from_env()`、`JMRConfig.from_env()`”，但真实容器传入的是 `CostGovernor(...).config = GovernanceConfig()` 默认值。用 `GovernanceConfig.from_env()` 模拟容器会把 P1 变量误记为有效来源。

#### 2.4.3 关于“三个来源全为 None”一句

探针确认：`CostGovernanceConfig.from_sources(None, None, None)` 时，我实测的 14 个预算/限额 `JME_JMR_COST_*` 字段全部取环境值（日 11、月 12、任务 15、run 16、全局 88、单次 13、token 31、调用 32、限流 33、熔断 96、expected tokens 77、expected cost 14、单价 1.5/2.5）。`from_env` 实际还有 `enforcement`、降级比例、TTL、`trip_on_overage`、`manage_period_spend`、`model_prices`、`fallback_models` 等字段，本节只列与预算/限额相关的 14 个。容器形态下 6 个覆盖字段仍取 `JME_JMR_COST_*` 值；`global`、`breaker`、`expected_tokens`、`price_in`、`price_out` 被 `JMRConfig` / `Settings` 覆盖；其余只由 COST 控制的字段不受影响。第 749 行“只有三个来源全为 None 时（探测 E），14 个 `JME_JMR_COST_*` 变量才全部生效”对“全部 14 个”而言方向正确，但会让人误以为部分来源存在时所有 COST 变量都失效；实际上 6 个覆盖字段仍然生效。这是 C 级文档措辞问题（V-1），不是 C-1 未关闭的主要原因；主要原因是上表 4 行的来源错误。

#### 2.4.4 影响与建议

- 运维只配 `JME_P1_TASK_TOKEN_LIMIT`、`JME_P1_TASK_CALL_LIMIT`、`JME_P1_RATE_LIMIT_PER_MINUTE`、`JME_P1_TASK_BUDGET_CNY` 时，不报错也不生效，任务 token/调用数/速率/任务预算实际处于 0（不限制）。这是原审计 C-1“静默失效”的同一类问题。
- 必须更正 §19.1 的 4 行与运维规则第 2 条；是否改代码让这些字段真正可配置（例如 `CostGovernor` 构造时使用 `GovernanceConfig.from_settings(settings)`，或让 `from_sources` 对这些字段接受显式 COST 覆盖）是行为变更，需负责人决定。
- 自检报告 §0.1 已在复审后把 C-1 改为“未关闭”，但仓库中的 JMR-06 文档仍是错误版本；本次以代码与文档现状判定 C-1 未关闭。

---

### 2.5 C-2（`enforcement=on` 且预算全为 0）

**结论：关闭。**

代码核对：

- `should_govern()`（`jme/app/jmr/cost_governance.py:994-997`）：`enforcement != "off" and (configured() or enforcement == "on")`，与 §19.2 一致。
- `configured()`（318-335）：13 个预算/价格/限额字段任一大于 0 才为真。
- `_budget_view`（863-899）：`budget <= 0` 时返回 `status=UNCONFIGURED`、`reason=f"{name}_budget_unconfigured"`、`remaining_cny=None`；只有 `budget > 0` 且 `projected > budget` 才返回 `DENY`。
- `_evaluate_checks`（1028-1145）：预算部分只把 `status == DENY` 的视图加入拒绝原因（1108-1110）；`UNCONFIGURED` 不拒绝。`task_token_limit` / `task_call_limit` / `rate_limit_per_minute` 为 0 时不检查。
- `reserve_run`（1147-1447）：`enforcement=on` 且全零时进入治理路径；无 token、无价格、`expected_cost=0` 时 `estimate` 返回 `zero_cost_declared / ALLOW`，预算全 `UNCONFIGURED`，最终允许并创建预占；未知价格（`expected_tokens>0` 且无价格）仍 `HOLD / price_unconfigured`。

测试核对：`jme/tests/test_jmr_cost_governance.py:514-551` 的 3 个测试：

1. `on` + 全零 + `expected_cost=0` → `allowed=True`、`ALLOW`、有 reservation id、五个维度全 `UNCONFIGURED`、`remaining_cny is None`；
2. `on` + 全零 + 已配置单价与 `expected_tokens` → `allowed=True`、估算成本 > 0、预算仍全 `UNCONFIGURED`；
3. `on` + 全零 + `expected_tokens>0` 但无价格/无 expected cost → `allowed=False`、`HOLD`、`price_unconfigured`。

这三条与代码实际行为一致，不是空断言；全量套件中全部执行并通过。

是否应视为缺陷：我倾向“不是代码缺陷，而是一个需要负责人确认的策略选择”。0 的语义被明确定义为“未配置”，不是“上限为 0”，也不是“无限”；`UNCONFIGURED` 让审计行可见；`enforcement=on` 但没有预算时，系统给的是可见性（预占、审计、UNCONFIGURED 标记），不是支出上限。`enforcement="on"` 这个名称容易让运维以为“已强制限额”，建议后续考虑启动告警（检测到 `on` 但 5 个预算维度全 0 时提示）或更明确的配置名；这属于 C 级建议，不影响 C-2 关闭。

---

### 2.6 C-3（1546 与 1545 + 1 skipped）

**结论：关闭（附注：自检的测试环境不完整）。**

本次按任务书要求设置 `FASTEMBED_CACHE_PATH=D:/JarvisAI/jme/data/models`，在工作目录 `D:\JarvisAI\jme` 运行：

```text
$env:FASTEMBED_CACHE_PATH='D:/JarvisAI/jme/data/models'
.\.venv\Scripts\python.exe scripts\run_tests.py -rs
```

结果：

```text
[P0-03A GATE RESULT] collected=67 executed=67 passed=67 failed=0 skipped=0 collect_only=False
[P0-03A GATE(plugin)] RESULT collected=1573 executed=1573 passed=1573 failed=0 skipped=0 collect_only=False
1573 passed, 1 warning in 204.60s (0:03:24)
EXIT_CODE=0
```

| 项 | 值 |
|---|---|
| collected | 1573 |
| executed | 1573 |
| passed | 1573 |
| failed | 0 |
| skipped | **0** |
| 安全子集 | 67/67 passed |
| GATE 结论行 | `RESULT collected=1573 ... skipped=0` |
| 退出码 | **0** |

这与任务书的预期一致（1573 收集 / 1573 通过 / 0 跳过 / 门禁退出码 0），也与修复报告 §9 的 `collected=1573` 一致，但**不是**自检报告 §7 的 `1572 passed + 1 skipped`。自检报告记录的命令与结果没有体现任务书/HANDOFF 要求的 `FASTEMBED_CACHE_PATH`；在不设置该变量时，`tests/test_embedding.py:54-60` 的 `test_fastembed_real_onnx_generation` 在 `provider.is_available` 为假时 skip，P0 门禁把任何 skip 判为执行对账失败并 exit 2。这是测试环境设置差异，不是 JMR/JKG 代码失败；自检的 skip 结果至少不是任务书要求的配置下的结果。

C-3 本身（解释 JMR-08 §11.2 的 1546 与审计时的 1545 + 1 skipped 差异）仍成立：模型可用时 1546 passed / 0 skipped，模型不可用时 1545 passed / 1 skipped；该差异来自运行环境，不来自代码。但自检报告的“本机 1 skipped 属环境性”只是未设置环境变量时的结果；在任务书要求的命令下，本机可以 0 skip、exit 0。自检报告应记录这一前提，不能把未设置的缓存路径当作不可消除的环境缺陷（见 N-7，C 级）。

附注：JMR-08 §12.1 的“收集 1546”是审计时点的基线；当前 HEAD 因新增 27 个用例（B-1 19 + B-3 5 + C-2 3）收集为 1573。该句没有声称当前 HEAD 仍是 1546，但建议后续加“审计时点”以免误读。

---

## 3. 范围与提交卫生核对（任务书 §4）

| # | 检查项 | 结果 | 证据 |
|---|---|---|---|
| 1 | `git show --stat d012230` 与修复报告 §8 的 12 个文件一致 | **通过** | 12 files changed, 969 insertions(+), 12 deletions(-)；3 个源码、3 个测试、5 个文档、1 个审计报告，无多余文件。 |
| 2 | 提交不含 `security_gate.py`、Schema、迁移、数据库、成本治理代码、`JMR.md`、HANDOFF 重命名、`JARVIS-HANDOFF-CLEANUP-01/` | **通过** | `git diff 7f813cd..d012230 -- jme/app/core jme/app/database jme/app/jmr/cost_governance.py jme/app/jmr/cost_policy.py jme/app/jmr/config.py jme/app/governance "docs/03-功能模块/JMR/JMR.md"` 行数为 0；提交清单不含这些路径。 |
| 3 | 新增行无凭证形态/真实 PII | **通过（带说明）** | 扫描 969 条新增行，正控 `sk-...`、`AKIA...`、`ghp_...`、私钥、DB URL、邮箱、手机号、JWT、Bearer 均被命中；真实新增行只命中审计文档中的示例 `https://user:pass@example.com/x`（`example.com`，非真实信息）。`hunter2` / `abc12345` / `SynthTolerant9` / `778899` 均为任务书允许的合成样本。 |
| 4 | 既有测试断言未被弱化/删除 | **通过** | `git diff 7f813cd..d012230 -- jme/tests` 的全部删除行只有 `test_jmr_cost_governance.py` 的一条 import（追加 `UNCONFIGURED`）；B-1 测试 +89/-0，B-3 测试 +102/-0，C-2 测试 +45/-1。没有删除或改写既有断言。 |
| 5 | 编辑过的文件没有混合行尾 | **通过** | `git ls-files --eol` 对 12 个文件无 `w/mixed`；CRLF 文件显示 `i/lf w/crlf`，LF 文件显示 `i/lf w/lf`。 |
| 6 | 提交消息 `fix:` 前缀且描述实际工作 | **通过（带说明）** | `fix: JMR-JKG-AUDIT-FIX-01 address audit B-1 and B-3, document B-2 and C-1..C-3`，正文逐项说明 B-1/B-2/B-3/C-1..C-3、测试数字与未改动范围。但正文有两处不准确：把 `password hunter2` 说成已 DENY（实际英文形态仍 ALLOW），把 `_memory_statuses` 说成“batched lookup”（实为逐 id 去重循环）。见 N-2、N-5。 |
| 7 | 远端持有该提交、无领先/落后 | **通过** | `HEAD == origin/main == d012230...`；`git rev-list --left-right --count origin/main...HEAD` = `0 0`；`git status -sb` 首行 `## main...origin/main`。 |
| 8 | 一并提交先前独立审计报告是否合适 | **可接受** | 新文档直接引用该路径，报告此前未被跟踪；提交使引用可解析，且扫描确认无真实凭证/PII。更干净的做法是单独 `docs:` 提交，但不构成缺陷。 |

补充：工作区另有其他 Agent 的 `docs/` 修改、暂存的 handoff 重命名与 `JARVIS-HANDOFF-CLEANUP-01/`，均未被本提交包含；复审未触碰这些文件。复审期间 `jme/app`、`jme/tests` 没有未提交改动，完整套件运行后也未产生项目文件改动；`jme/data/models` 中此前记录的 0 字节缓存文件时间戳未变（本次只设置了任务书要求的 `FASTEMBED_CACHE_PATH`，未写入 token/数据库）。

---

## 4. 完整套件复跑

命令与结果见 §2.6。补充说明：

- `scripts/run_tests.py` 只拒绝 `--noconftest`、`--confcutdir` 与 `-o addopts` 等绕过参数；本次只传 `-rs`（显示 skip 原因），仍是完整套件。
- 输出中的 `1 warning` 是 FastAPI/Starlette 的 `httpx` 弃用警告，不是失败。
- 没有运行任何 pytest 子集；探针是直接函数调用，不经过 pytest 门禁。
- 完整套件运行 204.60 秒，退出码 0。

---

## 5. 新发现

### N-1（B 级，应修）：C-1 §19.1 的 4 行来源表与真实容器路径不符

**位置**：`docs/03-功能模块/JMR/JMR-06-Cost-Governance-Development-Report.md:724,726-749`；相关代码 `jme/app/jmr/service.py:165`、`jme/app/governance/cost_governor.py:52-55`、`jme/app/container.py:214-221`。

**事实**：真实容器路径的 `governor` 是 `CostGovernor(manager, manager.settings)`，其 `.config` 是 `GovernanceConfig()` 的默认值，不是 `GovernanceConfig.from_env()`。因此：

- `task_token_limit = 0`，`JME_P1_TASK_TOKEN_LIMIT` 不生效；
- `task_call_limit = 0`，`JME_P1_TASK_CALL_LIMIT` 不生效；
- `rate_limit_per_minute = 0`，`JME_P1_RATE_LIMIT_PER_MINUTE` 不生效；
- `task_budget_cny` 在未设置 `JME_JMR_COST_TASK_BUDGET_CNY` 时为 `0.0`，`JME_P1_TASK_BUDGET_CNY` 不生效。

**影响**：运维按新表配置 `JME_P1_TASK_TOKEN_LIMIT` 等变量会静默无效，任务 token/调用数/速率/任务预算实际不生效；这与原审计 C-1 的“静默失效”同类，且新文档会误导排障。

**建议**：

1. 更正 §19.1 的 4 行与运维规则第 2 条，明确这三项当前在 JMR 容器路径固定为 0，`JME_P1_*` 与 `JME_JMR_COST_*` 都不生效；`task_budget_cny` 无 COST 覆盖时为 0，P1 不生效。
2. 由负责人决定是否修复接线（例如 `CostGovernor` 构造时使用 `GovernanceConfig.from_settings(settings)`，或让 `from_sources` 对这些字段接受显式 COST 覆盖）；在修复前不要把“已文档化”当作“已可配置”。

### N-2（C 级，建议）：`_memory_statuses` 是逐 id 去重循环，不是批量查询

**位置**：`jme/app/jkg/query.py:65-70,100-147`；修复报告 §4.2、提交消息。

**事实**：`_memory_statuses` 对每个唯一 memory id 调用一次 `_memory_status`，后者通过 `ReadOnlyProjection.read_memory` 单独打开只读连接查询。探针 3 个节点/2 个唯一来源 → 2 次状态查询；`list_nodes` 页上限 100，最坏情况下一次列表请求新增最多 100 次单行读取。

**建议**：若后续 JKG 列表接入路由，考虑在投影层增加一次 `IN (...)` 的批量读取；当前先修正报告/提交消息中“批量查询”的措辞。该问题不影响正确性，且 `_edge_payloads` 早已使用同一 helper，不构成本次回归。

### N-3（C 级，建议）：B-1 的误报面比报告列出的三种形态更宽

**位置**：`jme/app/core/sensitive.py:77-81`；修复报告 §3.3。

**事实**：宽容规则对“`密码`/`口令`/`通行码`/`passcode` + 任意 4 位以上拉丁字母/数字”都会命中。除报告列出的 `密码 policy 已更新`、`我用密码manager`、`Use a passcode lock on your phone` 外，本次构造的 19 条普通技术文本也会 DENY（`密码 SHA256 哈希存储`、`密码 maxlength 64`、`密码 placeholder`、`密码 autocomplete=new-password`、`Passcode Required`、`密码 2024 年度报告` 等）。

**判断**：JMR 层失败关闭可接受，核心门不扩展的判断也成立；但建议在报告中把“这一类形态”写得更明确，或在后续任务里评估“口令片段必须含数字/混合字符类”的收紧方案（代价是纯字母口令漏判）。这是取舍记录，不是本次修复的阻断项。

### N-4（C 级，建议）：`evaluate` 的 `exact_tokens` 没有生产调用方

**位置**：`jme/app/jmr/service.py:678-682,1325-1333`、`jme/app/jmr/bridge.py:297-299,381-383`。

**事实**：`evaluate` 支持 `exact_tokens`（live server secrets），`service.py:1325-1333` 也提供了 `_exact_tokens()`（从 `settings.api_token` / `settings.llm_api_key` 取值）；但 `_exact_tokens()` 只在 `service.py:1168` 的 `safe_error_message` 使用，所有 `evaluate_privacy(...)` 调用都没有传 `exact_tokens`。因此，一个没有正则形态的 live token 如果出现在记忆正文或提案文本中，JMR 的 `evaluate` 不会识别它；`assert_writable` 在 `bridge.py:296` 对 `corrected_content` 的调用也没有传 `exact_tokens`。

**建议**：在 JMR-07 的后续接线任务中登记：若未来调用方传入预脱敏文本，必须同时传 `original_text`；若希望 live token 也走 JMR 判定，需要把 `exact_tokens` 接入 service/bridge 的 `evaluate` 与 `assert_writable`。这不是本次 B-1 的回归，但属于同一类“凭证不外发”的残余缺口。

### N-5（C 级，建议）：提交消息对修复样本的描述不准确

**位置**：`d012230` 提交消息正文第 1 条。

**事实**：提交消息写“separator-less credentials such as `password hunter2` are DENY instead of ALLOW”，但独立探针显示 `password hunter2`、`my password is hunter2`、`the password is hunter2` 仍为 ALLOW；实际被修复的是 `密码 hunter2`、`口令 abc12345`、`passcode SynthTolerant9`、全角 `ｐａｓｓｃｏｄｅ` 与 `验证码…778899`。同一消息还把 `_memory_statuses` 说成“batched lookup”，与 N-2 的事实不符。

**建议**：不要改写已推送历史；在后续 release note / 修复报告更正说明中明确正确样本，避免读者误以为英文 `password ...` 形态已修复。

### N-6（C 级，建议）：宽容规则对 `改为` / `已改为` / `已经改成` 等自然语序仍漏判

**位置**：`jme/app/core/sensitive.py:77-81`（规则定义）；`jme/app/jmr/sensitive.py` 的并集只是复用该规则。

**事实**：独立探针显示：

```text
DENY  | 密码改成hunter2
DENY  | 密码 改成 hunter2
DENY  | 密码设为hunter2
DENY  | 密码设置为hunter2
ALLOW | 密码改为hunter2
ALLOW | 密码 改为 hunter2
ALLOW | 密码已改为hunter2
ALLOW | 密码已经改成hunter2
```

`改为` 不在规则的可选分隔词中，`已经` 等副词也会打断匹配。修复报告 §2.3 的“仍 ALLOW”清单只列了英文、全角、pin、零宽等形态，没有列这一类中文自然语序。

**建议**：把 `改为`、`已改为`、`已经改成` 等加入已知边界，或在下次规则收紧时统一评估；不要在本次提交中顺手改核心规则。级别 C：这是规则层覆盖边界，不是本次 JMR 并集修复的回归。

### N-7（C 级，建议）：自检的完整套件结果与任务书要求的 `FASTEMBED_CACHE_PATH` 配置不一致

**位置**：`deliverables/reports/JMR-JKG-AUDIT-FIX-01-VERIFICATION-REPORT.md` §7；`docs/04-开发记录/JMR/JMR-JKG-AUDIT-FIX-01-Report.md` §9。

**事实**：自检报告记录 `1572 passed + 1 skipped`，并把 skip 归因于本机 FastEmbed 的 0 字节模型；其记录的命令与结果没有体现任务书/HANDOFF 要求的 `FASTEMBED_CACHE_PATH=D:/JarvisAI/jme/data/models`。本次按该要求运行得到 `1573 passed / 0 skipped / exit 0`。因此自检的“1 skipped 是环境性、不可消除”说法不成立：在任务书要求的配置下本机可以全通过；至于自检为何仍 skip，需要实施方补充其实际命令与环境变量，不能把未确认的配置当作代码基线。

**建议**：后续验证报告记录完整命令与环境变量，并在与任务书相同的配置下复跑；不要把未确认配置的结果当作代码基线。级别 C：这是验证过程问题，不是代码缺陷。

### 对自检 V-1～V-4 级别的判断

| 编号 | 自检级别 | 我的判断 | 理由 |
|---|---|---|---|
| V-1（§19.1 末句概括过强） | C | **C，合理** | 是文档措辞问题；但它不是 C-1 未关闭的主要原因，主要原因是 N-1 的 4 行来源错误。 |
| V-2（`_memory_statuses` 逐 id 查询） | C | **C，合理** | 已去重、受 `MAX_PAGE_SIZE=100` 限界、当前无消费方；不是正确性缺陷。 |
| V-3（英文 `password ...` 等仍 ALLOW） | C | **C，合理** | 审计 §6.4 已披露的规则层边界，修复前也是 ALLOW，不是本次回归；但应在“B-1 已修复”的表述中保留限定。 |
| V-4（误报面比报告举例更宽） | C | **C，合理** | 只影响 JMR 派生提案，不影响原始记忆；是否收紧是负责人政策决定，不是阻断项。 |

自检报告没有把 N-1 单独列为 B 级发现（它在复审后 §0.1 才承认 C-1 未关闭）；也没有记录 N-4（`exact_tokens` 未接线）、N-5（提交消息样本错误）、N-6（`改为` 语序漏判）、N-7（测试环境不完整）。这些是本报告新增的观察，均不构成 A 级阻断。

---

## 6. 总体结论

**有条件通过。**

- **代码修复成立**：B-1 的并集修复准确，审计所指的中文无分隔符形态全部 DENY，PII/注入不能降级，`original_text` 路径有效，响应不泄漏值，核心门未改动；B-3 的列表标注完整，不隐藏、不改变分页/过滤/排序，哨兵语义正确，全部生产调用方输出未被改变。
- **B-2 的文档更正属实**：4 个辅助函数确实没有生产调用方，`app/jmr/` 没有网络/模型 SDK 导入，4 处 logger 不携带正文；“不接线”的判断合理，异常消息未穷举审计是已知边界。
- **C-2、C-3 关闭**：C-2 的文档与 3 个特征测试与代码真实行为一致；C-3 在任务书要求的 `FASTEMBED_CACHE_PATH` 下独立复跑为 1573/1573/0、exit 0，自检的 1572+1 与任务书要求的配置不一致（其结果未显示该变量）。
- **C-1 未关闭**：新增 §19.1 表的 `task_token_limit`、`task_call_limit`、`rate_limit_per_minute` 与 `task_budget_cny` 兜底行错误；真实容器路径这三项固定为 0，`JME_P1_*` 也不生效。这是新发现 N-1（B 级，应修），需要更正文档，并由负责人决定是否修复接线。
- **无 A 级阻断项**；B-1 的核心门缺口（`密码 hunter2` 仍可通过 `assert_writable`）是本次有意不扩展的已知项，应继续保留在审计跟踪中。

### 6.1 剩余事项清单

| # | 事项 | 级别 | 负责方 | 关闭条件 |
|---|---|---|---|---|
| 1 | 更正 JMR-06 §19.1 的 4 行与运维规则第 2 条 | B | 文档/实施 | 表格与真实容器路径一致；C-1 可随之关闭（无需改代码） |
| 2 | 决定是否让 `JME_P1_*` / `JME_JMR_COST_*` 对这些字段真正生效 | 负责人决策 | 负责人 | 若改代码：`CostGovernor` 构造或 `from_sources` 变更 + 测试；若不改：文档明确固定为 0 |
| 3 | 确认 B-1 误报取舍（19 条普通文本 DENY） | 负责人决策 | 负责人 | 接受失败关闭，或按“口令片段含数字/混合字符类”收紧（需评估纯字母口令漏判） |
| 4 | 核心门 `assert_writable` 是否引入宽容规则 | 负责人决策 | 负责人 | 先做真实数据只读计数 + 误报评估；本次不建议扩展 |
| 5 | `evaluate` / `assert_writable` 接入 `exact_tokens` | C | 后续 JMR-07 接线 | service/bridge 传入 live tokens，并有用例 |
| 6 | JKG 列表接路由前把 `_memory_statuses` 改为 `IN (...)` 批量查询 | C | 后续 JKG 接线 | 单次列表查询数不随节点数增长 |
| 7 | 修正提交消息/报告中的 `password hunter2` 与“batched”措辞 | C | 文档 | 后续 release note 或更正说明写清正确样本 |
| 8 | 在已知边界中补 `密码改为` / `已改为` / `已经改成` | C | 文档/规则维护 | 报告列明，或下次规则收紧时统一处理 |
| 9 | 真实设备端到端、调度器宿主、并发压测 | 未覆盖 | 后续验收 | 另行授权 |

### 6.2 状态区分

| 维度 | 状态 |
|---|---|
| **代码已实现** | B-1 的 `_classify` 并集；B-3 的 `list_nodes` 状态与 `node_payload` 哨兵。B-2/C-1/C-2 没有代码变更（B-2 不接线，C-1/C-2 仅文档/测试）。 |
| **测试已通过** | 完整套件 1573 collected / 1573 passed / 0 failed / 0 skipped，安全子集 67/67，P0 门禁 exit 0；新增 19 + 5 + 3 个用例全部执行并通过。 |
| **真机已验证** | **没有**。未做真实设备端到端、调度器宿主实测、并发/长稳压测。 |
| **已部署** | **没有**。未部署、未迁移生产数据库、未改 Schema v6。 |

---

## 7. 只读声明与未覆盖项

### 7.1 只读声明

本次复审未修改任何项目源码、配置、测试、数据库或文档；唯一写入的项目内文件是本报告。未执行任何 git 写操作（`add` / `commit` / `push` / `reset` / `clean` / `checkout` / `stash` 均未执行），未部署，未连接生产数据库，未读取 `jme/data/.jme_token`、密钥或 `jme/data/jme.db` 内容。探针脚本与 pytest 日志均位于项目树外 `D:/audit_probe_tmp/`；B-3 探针的 SQLite 文件在系统临时目录，结束后已删除。报告中出现的 `hunter2`、`abc12345`、`SynthTolerant9`、`778899`、`13800138000`、`user:pass@example.com` 均为合成样本或示例域名，不是真实凭证/个人信息。

### 7.2 未覆盖项

1. 未对真实 `memory_records` 与聊天抽取候选做双规则只读扫描；B-1 的误报评估只基于合成样本，不能给出真实误报率。
2. 未对 `app/jmr/` 的异常消息做穷举审计；只确认了 4 处 logger 的格式化参数不含正文。
3. 未改动、也未验证核心写入门 `assert_writable` 的规则扩展；只做了 `密码 hunter2` / `密码是 hunter2` 等点测。
4. 未做真实设备端到端、调度器宿主实测、并发/长稳压测；JKG 当前无路由/消费方，未做端到端查询。
5. 未运行前端套件；本任务未改前端文件。
6. 未验证 `send` / 网络路径的 `exact_tokens` 行为；N-4 只基于生产调用方的静态核对。

*本报告为只读独立复审产物。最终是否关闭 C-1 及其余事项，由负责人依据本报告与后续更正决定。*
