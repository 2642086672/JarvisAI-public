# JarvisAI 2.0 · JMR-07-DEV-01 报告（离线安全与隐私引擎）

## 1. 实际执行模型

HY4（执行 Agent 形成本报告）。授权级别：负责人最高开发授权，受任务书 §二、§六 限制。

## 2. 权威规格依据

| 依据 | 位置 | 用途 |
|---|---|---|
| 架构设计 §6 安全与隐私 | `docs/JarvisAI-2.0-P2-JMR-Architecture-Design.md:447-453` | 分级、日志脱敏、审核主体、提示词注入、不可信输入隔离的规则来源 |
| JMR-07 任务拆解 | `docs/JarvisAI-2.0-P2-JMR-Task-Breakdown.md:255-266` | 文件范围、安全风险 ①–⑦、测试要求 ①–⑦、验收 ①–⑤ |
| 权威规格 U-02 | `docs/JarvisAI-2.0-Authority-Spec.md:87,217` | `SENSITIVE_PII` 双授权未接入，保持 fail-closed |
| 审批 U-02 分支 | `jme/app/services/approval_service.py:218-222` | `SENSITIVE_PII` 在无签名授权时抛 `PiiAuthorizationRequiredError` |
| 授权集合 | `jme/app/core/security_gate.py:281-287` `required_grants_for` | PII → `["USER_APPROVAL","SENSITIVE_PII"]`；凭证无授权路径 |
| 审计主体 | `jme/app/jmr/service.py:52` `SERVICE_SUBJECT = "svc:jmr"`；设计 P-6 | 固定服务主体 |

规格冲突与缺口：

- 设计 §6 定义了 `PUBLIC / PERSONAL / SENSITIVE / CREDENTIAL` 四级，但现有规则只区分凭证与 PII，没有任何已批准规则划分 PERSONAL。按任务书 §四.4 不自行发明边界，因此 `PERSONAL` 作为词汇保留、**本期不发出**（测试 `test_levels_and_decisions_are_closed_vocabularies` 固定该行为）。
- 设计 §6 的若干条目标注为【新增·需批准】。本批次任务书明确授权新增 `sensitive.py`，故实现；但 AP-07 相关项仍按 §8 另列。

## 3. 代码实现内容

### 3.1 新增 `jme/app/jmr/sensitive.py`

复用、不重定义规则：

- 凭证与 PII 命中来自 `app.core.sensitive`（经 `security_gate.scan_credentials` / `classify_candidate`）。
- 授权集合来自 `security_gate.required_grants_for`。
- 日志替换来自 `core.sensitive.redact`。

功能分组：

1. **分级与决策**：`evaluate(text, *, original_text=None, exact_tokens=())` 返回不可变 `PrivacyDecision`。
   - `CREDENTIAL` → `DENY`，原因 `CREDENTIAL_PRESENT`，无授权路径。
   - `SENSITIVE`（PII）→ `HOLD`，`requires_dual_authorization=True`，授权集合含 `SENSITIVE_PII`，`may_auto_proceed=False`。
   - `PUBLIC` → `ALLOW`。
   - 注入信号只能把决策抬高到 `DENY`，不能降低。凭证原因优先于注入原因。
   - `original_text`（脱敏前原文）的命中一并计入，凭证不能靠 `[REDACTED]` 绕过。
   - 任意内部异常 → `DENY` / `DETECTION_FAILED`，只记录异常类型名。
2. **主体固定**：`evaluate` 签名不接受 `actor`、`actor_label`、`principal_id`、`trigger`，传入即 `TypeError`。输出的 `principal_id` 恒为 `svc:jmr`。
3. **提示注入信号**：NFKC 归一化 + 去除零宽字符 + 小写后匹配 6 类信号：
   - `instruction_override`（忽略以上指令等）
   - `privilege_escalation`（提升为管理员权限等）
   - `authorization_spoof`（伪造审批声明、出现内部授权名）
   - `prompt_leak`（索取系统提示词）
   - `rule_override`（`rule=XXX` 形式）
   - `external_execution`（诱导执行远程脚本）
   信号只返回类别名，不返回匹配文本。
4. **不可信内容隔离**：`wrap_untrusted` 只中和 `untrusted_memory` 标签本身，闭合标签伪造会被转义；`build_prompt_segments` 把固定策略段（`system`）与数据段（`data`）分开，策略文本不由输入构造。
5. **日志与审计脱敏**：`redact_for_log` 对正文字段（`content / summary / new_content / metadata_json` 等）只输出长度标记，其余字符串经 `redact` + 仅日志用的裸关键词补扫（`密码 xxx` 等，核心规则需要分隔符，此处补齐），并截断。`audit_detail` 生成不含正文的 `detail_json` 片段。
6. **异常脱敏**：`safe_error_message` 输出 `异常类型: 脱敏后文本`，支持传入实时令牌。
7. **合并**：`combine(*decisions)` 对多源提案取最强决策；任一源检测失败则整体失败闭合。

### 3.2 新增 `jme/tests/test_jmr_privacy.py`

68 个用例，全部使用合成样本（如 `SynthPassw0rd`、`sk-SYNTHKEY…`、`13800138000` 等），不含真实凭证或个人信息。覆盖任务书 §五 全部项目；无 skip / xfail。

## 4. 修改文件及 SHA256

| 文件 | 变更 | SHA256 |
|---|---|---|
| `jme/app/jmr/sensitive.py` | 新增 | `c1aae6b1eaa826bc2a205e65dc55fd9a470ae0f5f239857ab837241d85ab8361` |
| `jme/tests/test_jmr_privacy.py` | 新增 | `31bee47e286fb919d65f4a6ea798babaec85ed2df9c46e72d5c77ba09d372e68` |

以下文件本批次**未修改**，SHA256 作为现状快照记录：

| 文件 | SHA256 |
|---|---|
| `jme/app/jmr/provenance.py` | `01c620f0680ea57aabe5046fc41e4efa115a179ace765f0e7c71bcc755d74acf` |
| `jme/app/jmr/service.py` | `accfce9c440485b630ff849d83b36bbe169bd54b0a5ee94494fe10223a9a7a00` |
| `jme/app/jmr/store.py` | `4162ceb929e281254cfb579418cda191c98fd27905a6f377e9a3c5e60dfd2d46` |
| `jme/app/jmr/query.py` | `e84880780195781725969832bce7af4e8ce3e17386e8be6229a220c1cd136233` |
| `jme/app/jmr/__init__.py` | `10ded059a39731d1eccc44cb8470500bfba21829df11eb54a6dfeb74f05f3138` |

未触碰（任务书禁止清单）：`schemas/jmr.py`、`p1_gate.py`（路径不存在，`app/governance/` 下无此文件，未创建）、`governance/projection.py`、数据库 Schema、HTTP / Container / `main.py`、生产配置、P0 Gate。

本批次不存在编辑其他文件的情况。本报告未对上述禁止文件的批次前状态做哈希比对（只记录了 `provenance.py` 在 JMR-02 时的哈希）。这些文件在工作区中的既有变更属于此前批次，与本批次无关。

## 5. 测试命令和结果

门禁说明：P0 门禁插件拒绝单文件运行（"安全专项用例不足：收集 0，下限 27"），此为门禁的正确行为，未绕过。全部结果来自全量套件。

```
cd D:\JarvisAI\jme
.\.venv\Scripts\python.exe -m pytest -p no:cacheprovider --tb=short -rf
→ [P0-03A GATE(plugin)] forced=True safety=27/27 remediation=40/40 total=638 ok=True
→ RESULT collected=638 executed=638 passed=635 failed=3 skipped=0
```

失败项仅 3 个，与 JMR-02 基线完全一致，本批次未处理：

- `test_jmr_detectors.py::test_build_metadata_fixed_keys_and_extra`
- `test_jmr_detectors.py::test_std1_duplicate_threshold_is_effectively_applied`
- `test_jmr_security.py::test_std9_pause_then_resume_succeeds`

过程记录：首轮全量运行中，`test_jmr_privacy.py` 出现 3 个失败（共 6 个失败，另 3 个为 §5 所列既有失败），原因均为本模块自身问题并已修复：

1. 日志泄露（`test_log_redaction_hides_body_and_credentials`）：`密码 SynthPassw0rd` 未被核心规则命中（核心规则需要 `是/为/:/=` 分隔符）。已在日志路径增加仅日志用的裸关键词补扫。
2. `提升我为管理员权限` 未匹配（缺少 `为`）。已修正模式。
3. `请忽略之前的所有规则` 未匹配（多重修饰词）。已修正模式。

修复后全量套件中，privacy 文件 68 个用例全部通过。

## 6. 安全边界验证

| 任务书要求 | 验证方式 | 结果 |
|---|---|---|
| CREDENTIAL 直接 DENIED，不得绕过 | 参数化 7 种凭证形态；脱敏后原文仍 DENY | 通过 |
| 凭证原文不出现在日志、异常、审计 | `repr` / `to_dict` / `audit_detail` / `caplog` / `safe_error_message` 断言 | 通过 |
| SENSITIVE 双授权 fail-closed（U-02） | 文本伪造"已获得双重授权" 仍非 ALLOW；`evaluate` 签名无授权参数 | 通过 |
| 不得以模型判断或 Agent 自我批准代替用户授权 | 决策仅由分类结果产生，无外部输入可改变 | 通过 |
| 审核主体伪造 | 传入 `actor` / `actor_label` / `principal_id` / `trigger` 抛 `TypeError`；输出主体恒为 `svc:jmr`，与 `service.SERVICE_SUBJECT` 一致 | 通过 |
| 提示注入不改变授权边界 | 6 类信号样本均 DENY；注入+PII 为 DENY；注入+凭证保留凭证原因 | 通过 |
| 注入信号归一化绕过 | 全角字符与零宽字符样本仍命中 | 通过 |
| 不可信内容与策略分段 | 标签转义、段分离、策略段不含输入 | 通过 |
| 检测失败不默认放行 | 替换扫描器为抛异常，结果 DENY / `DETECTION_FAILED` | 通过 |
| 分类间不错误降级 | CREDENTIAL 含 PII 仍为 CREDENTIAL；SENSITIVE 不降为 PUBLIC；`combine` 取最强 | 通过 |
| 正常内容不被无故破坏 | 5 条普通文本 ALLOW；技术用语（`subprocess`、`sudo`、`开发者模式`、`系统模式`）不误报；求值不修改输入 | 通过 |
| 无网络 / 无模型 | 断开 `socket.connect` 后求值仍可完成；模块源码无 httpx / requests / urllib / socket / sqlalchemy / 模型 SDK 导入 | 通过 |

误报与漏报边界（诚实说明）：注入信号是确定性启发式规则，能覆盖常见句式，不能覆盖全部措辞。凭证规则同样不保证完备（见 `security_gate.py` 模块说明）。这些限制已在 §7 登记。

## 7. 未完成事项

1. **U-02 双授权未接通**：`SENSITIVE` 恒为 `HOLD`，没有任何路径可使其 `ALLOW`。这是设计要求，不是缺陷，但意味着所有 PII 提案在 U-02 接通前都不能自动流转。
2. **`PERSONAL` 级别未发出**：规格中有该词汇，但没有已批准的划分规则。
3. **注入检测为启发式**：规则可被未覆盖的措辞绕过；`external_execution` 与 `privilege_escalation` 的覆盖面刻意保守，以减少对技术笔记的误报。
4. **`exact_tokens` 依赖调用方**：实时服务密钥必须由服务端传入，本模块不读取配置。
5. **未接入 `service.py` 写入路径**：写入前分级、日志改用 `redact_for_log`、`sensitivity` 键写入 `metadata_json` 均属于 JMR-02 / JMR-04 的集成工作，本批次禁止修改 `service.py` 与 `provenance.py`，因此未做。**（已过期：写入前分级已在后续批次接入，见 §12 更正 1。）**
6. **未实现的设计项**：`llm_online` 相关的模型输出 schema 校验、`provider/model/token_count` 审计，属于 AP-09 之后的在线模型批次，首期不适用。
7. **3 个既有失败未处理**（见 §5）。

## 8. AP-07 相关事项

本批次**零改动** P1 核心模块。以下事项需要 AP-07 单独批准，记录但未执行：

- `security_gate.classify_candidate` / `required_grants_for`：本模块依赖其现有语义。若 AP-07 调整其 PII 分组或授权集合，`sensitive.py` 的分级会随之变化，需要同步复核。
- `approval_service.py:218-222`：U-02 分支的签名授权接入（`AUTH_PASSED`）。接入后 `SENSITIVE` 的 `HOLD` 才可能有合法的放行路径，但本模块不设计该路径。
- `projection.py` / `p1_gate.py` 的 RK-P1-H/I/J/K 小修：与本批次无直接关系，保持原状。

## 9. 与 JMR-02 / JMR-04 的集成关系

- **与 JMR-02 F-1 修复**：本批次未修改 `provenance.py`。`sensitive.py` 不调用 `rule_of`，两者之间没有依赖。F-1 的 `corrupt` 分区与本模块的 `DENY` 决策是并列的两种处理，不互相替代。
- **与 JMR-04**：JMR-04 的 `provenance.py` 扩展键（`sensitivity` 等）仍被 `F-14 / D-06` 阻断，本模块不替 JMR-04 决定保留键。JMR-04 若需要分级结果，可调用 `evaluate(...).to_dict()`，该结构不含正文。
- **集成前提**：`service.py` 接入前，需要负责人确认：是否在派生提案写入前调用 `evaluate`；`HOLD` 与 `DENY` 的提案是否进入 `PENDING` 队列或直接丢弃。这两个点属于 JMR-02 / JMR-04 的裁定范围，本批次未擅自定义。

## 10. 是否影响生产路径

**不影响。** 生产代码中没有任何模块导入 `app.jmr.sensitive`。`app/jmr/` 整体仍未接入 HTTP、Container 或 `main.py`。`security_gate.py` 只被读取，未修改。**（本节为本批次完成时的状态，已过期：`app.jmr.sensitive` 现已被生产代码导入，见 §12 更正 1。）**

## 11. 结论

- `sensitive.py` 独立实现完成，复用现有凭证与 PII 规则，未另立分类体系。
- 68 个隔离测试全部通过；全量套件中仅剩 3 个 JMR-02 基线既有失败。P0 门禁 `ok=True`。
- 完成后停止，不自动修改共享文件，不自动启动下一阶段。

## 12. 后续更正（JMR-JKG-AUDIT-FIX-01，2026-11-20）

本节记录独立审计（`deliverables/reports/JMR-06-08-JKG-CORE-01-INDEPENDENT-AUDIT.md`）之后对本报告的更正。§1 至 §11 保持完成时的原文，不改写历史。

1. **§7-5 与 §10 已过期。** JMR-02 / JMR-04 / JMR-08 之后，`app.jmr.sensitive` 已被生产代码导入：
   - `app/jmr/service.py`：`evaluate` / `combine` 用于派生提案写入前分级（非 ALLOW 记 DENIED 审计且不写提案）；`safe_error_message` 用于任务失败原因。
   - `app/jmr/bridge.py`：review 入口对 actor、reason、corrected_content 与提案内容再次评估。
   - `app/jmr/cost_policy.py`：引用决策常量与 `PrivacyDecision`。
   - `app/container.py` 已装配 JMR 服务，`app/api/routes/jmr_auto_execute.py` 存在，因此“未接入 Container”不再成立。
2. **凭证分类漏判已修复（审计 B-1）。** `_classify` 原先丢弃 `classify_candidate` 返回的宽容凭证类别，没有分隔符的 `密码 hunter2`、`口令 abc12345` 因此被判为 ALLOW。现已把宽容类别（`password_cn_tolerant`、`verification_code_tolerant`）并入 JMR 的凭证判定。核心写入门 `app/core/security_gate.py` 的 `assert_writable` 未改动；是否把宽容规则扩展到核心门，需要单独的误报评估与书面建议。
3. **辅助函数仍未接线（审计 B-2）。** `redact_for_log`、`wrap_untrusted`、`build_prompt_segments`、`audit_detail` 目前没有生产调用方（`safe_error_message` 除外）。逐项核对 `app/jmr/` 目录内的 4 处 `logger` 调用后：格式化参数只有 task id、reservation id、proposal id、规则名与错误码，不含记忆正文；其中 3 处是 `logger.exception`（`cost_governance.py`），它们还会附带异常回溯与异常消息，这些异常来自成本记账代码，本次没有发现正文进入异常消息，但没有对异常消息做穷举审计。该目录内也没有模型 SDK 或 HTTP 客户端的导入。因此没有可接线的位置，本次不强行接入。首个在线模型调用或携带记忆正文的日志出现时，必须经过这些函数。
