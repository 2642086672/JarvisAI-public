# UI-POLISH-02 交付报告（聊天栏模型 Logo / 思考强度 + 成本可自定义 + iOS JKG 纯概览）

- 任务编号：UI-POLISH-02
- 仓库：`D:\JarvisAI`，分支 `main`
- 基线：`c26800b`（回退点 tag `pre-ui-polish-02` → `c26800b`，仅本地）
- 交付提交（已推送）：
  - `96da949` feat(ui): add customizable budget settings, slim iOS JKG overview, and polish tabs
  - `9a21a25` feat(chat): move model picker with brand logo and reasoning effort above composer
- 远端核对：`git ls-remote origin refs/heads/main` = `9a21a25ba18aa8cbd0ebd166d58663a28a76f90d`，与本地 HEAD 一致。
- 状态：代码、门禁、两个原子提交、推送与远端核对均已完成；真机视觉点验待用户执行。

---

## 1. 一键回退

回退两个提交（不改写历史）：

```powershell
git -C D:\JarvisAI revert --no-commit 9a21a25 96da949; git -C D:\JarvisAI commit -m "revert: roll back UI-POLISH-02"
```

只回退聊天栏：`git -C D:\JarvisAI revert 9a21a25`。只回退预算与 JKG：`git -C D:\JarvisAI revert 96da949`。

注意：两个提交的依赖是 `96da949`（预算层、主题令牌）在前，`9a21a25`（聊天层）在后。聊天层的预检使用了 `BudgetStatus.hardStopEnabled`，所以只回退 `96da949` 而保留 `9a21a25` 会导致编译失败。需要整体回退时请一起回退两者。

---

## 2. 门禁结果（串行实跑）

| 门禁 | 命令 | 结果 |
|---|---|---|
| 类型检查 | `npx tsc --noEmit` | exit 0，0 错误 |
| 前端全量单测 | `npx jest --runInBand` | `Test Suites: 1 skipped, 98 passed`；`Tests: 4 skipped, 981 passed, 0 failed`；exit 0 |
| iOS bundle 静态构建 | `npx expo export --platform ios --output-dir %TEMP%\ui-polish-02-bundle --clear` | exit 0，1353 个模块，`entry-*.hbc` 生成 |
| 零越界 | `git diff --name-only pre-ui-polish-02 -- jme src/services/database` | 空（exit 0） |
| 空白与行尾 | `git diff --check`（`core.whitespace=cr-at-eol`） | exit 0；本次所有改动文件统一为 CRLF，末尾换行齐全 |
| 凭据形态扫描 | `git diff -G ...`（选项在 `--` 之前）与工作区 `Select-String`（新建文件） | 0 命中 |
| 暂存区洁净 | 提交前 `git diff --cached --name-only` | 空（规则 #42） |

说明：

- 4 个跳过用例是仓库既有基线（规则 #72 记录的同类），不是本次新增。
- `jme\data\jme.db` 的 SHA-256 本次无法读取：JME 服务（由 `open-expo-jme.ps1` 启动）正在占用该文件。本任务未对 `jme/` 做任何改动（`git diff` 为空），且未执行任何 DDL；请以 `jme/` 零改动作为依据。

---

## 3. 两个提交的内容

**`96da949` 预算、JKG、设置、记忆、主题（27 个文件）**

- 预算可自定义（`src/services/budget/budgetSettings.ts`，新）：
  - 上限（元，正数，≤ 100000）、三档预警阈值（1–99 整数，严格递增）、100% 硬停开关（默认开启）。
  - 持久化沿用 `app_settings` 键值表，不新增表、列或迁移。
  - 保存时同一事务内 `UPDATE budget_periods SET total_micro_cny`（数据更新，非 DDL），保证守护与成本页口径一致。
  - 损坏或非法的存储值回落到默认配置（20 元、硬停开启，fail-closed）。
- `budgetGuard`：阈值参数化（默认 [50,80,90] 与原行为一致，整数比较）；状态带出阈值与硬停开关；硬停关闭时 `reserve` 不抛错；`config()` / `saveConfig()` 经同一串行队列。
- 成本页「自定义预算」编辑器（`app/(tabs)/budget.tsx`）：上限、三档阈值、硬停开关；关闭硬停需二次确认弹窗；保存后 Hero 卡、策略卡实时联动。
- 「90 条流水 vs 0 天趋势」根因修复：
  - 根因：趋势、昨日、日均原先读取 `snapshot.records`，该数组按当前时间范围过滤（默认 `today`）且最多 50 条，与全量计数口径不一致。
  - 修复：`SqliteCostCenterRepository.listDailyTrend` 新增近 30 个本地日的真实流水按日聚合（不受范围和 50 条上限影响，只返回有流水的日，不补零）。趋势、昨日、日均统一改用 `snapshot.dailyTrend`。
- JKG 纯概览（`src/features/jkg/JkgWorkspace.tsx`）：
  - 保留：就绪状态、ACTIVE 节点数与有效关系数（`jkgStore.loadSummary`，只读，`pageSize: 1` 取 `meta.total`，截断为 null 显示「—」）、实体类型分布、最近同步状态。
  - 「立即同步」只刷新服务端状态与概览，不发起写入。
  - 移除节点与关系明细、搜索和分页。
  - 「明细不在手机端」说明卡：真实告知节点与关系的完整明细仅由 JME 服务端的只读 JSON 接口（`/api/v1/jkg`）提供，项目没有内置 Web 管理台（不做假链接或空入口）。
  - 历史建图区块（`JkgInitializerSection`）保留，它是既有的独立建图流程。
- 设置页：挂载时幂等 hydrate `personaStore` 与 `providerStore`（store 内有 isLoading / isLoaded 守卫）；「运行模式 / 真实模型」短标签；去掉写死的「20 元」描述。
- 记忆页：「记忆汇总」默认收起，可一键展开；整理页去掉「功能可用不等于已经发生过治理。」。
- 主题（P2-1 / P2-2）：新增 `primaryFill` / `primaryFillText`（#2563EB 配白字，5.169:1）；亮色 accent 与两套主题的 brandStart / brandEnd / userBubble 改为 #2563EB / #4F46E5（白字 ≥ 5.169:1）；暗色 accent 保留 #60A5FA 仅用于文字。`Button` 主按钮改用 primaryFill。
- 用户可见的「20 元」写死文案统一改为「开发预算」（模型选择页、服务商列表与编辑页、目录页、关于页、模型页、成本页说明）。

**`9a21a25` 聊天栏（18 个文件）**

- 顶部瘦身为单行（返回 + 品牌标识 + 会话标题 + 新建 / 列表）；关联项目胶囊保留。
- 输入框上方控制条（`ModelReasoningBar`，30–34px）：
  - 左侧模型胶囊（`ModelBrandLogo` + 模型名）→ 既有 `/model-picker` 路由。
  - 右侧思考强度四档：默认 / 低 / 中 / 高。
- `ModelBrandLogo`：`resolveModelBrand` 纯函数，子串匹配（大小写不敏感），覆盖 DeepSeek、Claude/Anthropic、OpenAI/GPT、Qwen/通义、Gemini/Google、GLM/智谱、Kimi/Moonshot、MiniMax、LongCat、MiMo；纯 RN 渲染，零图片、零依赖。
- 推理强度透传：`ReasoningEffort`（`types/chat.ts`）→ `chatStore` → `chatEngine` → `openAICompatibleAdapter`。
  - 默认档：请求体绝对不含 `reasoning_effort` 键（非流式与流式两条路径均有断言）。
  - low / medium / high：原样写入。
- 发送前预检（`chatEngine.preflight`）改为与 `BudgetGuard.reserve` 同一口径：只有硬停开启时，预算用尽才拒发；拒发文案读取实际上限，不再写死「20 元」。
- P2-6：`ProjectPickerSheet` 手动输入区补 `KeyboardAvoidingView`。
- 发送按钮改用 `primaryFill` / `primaryFillText`。

---

## 4. 只读审查与处理

审查子节点（Qwen4 Max，medium）独立读源码、diff 并实跑 `budgetSettings` 测试，结论：P0 = 0。

- **P1-1（已修）**：预检只看预算等级、不看硬停开关，关闭硬停后新消息仍被拦截，且文案写死「20 元」。修复见第 3 节，并新增引擎级测试「硬停关闭时预算已用尽仍放行」（`tests/unit/realChatEngine.test.ts`）。
- **P2 已处理**：
  - 写死「20 元」的用户可见文案（模型选择页、服务商列表 / 编辑 / 目录页、关于页、模型页、成本页说明）。
  - 成本页「只读 / 不修改预算」的自相矛盾文案。
  - JKG 入口描述（记忆页、`app/jkg.tsx`）改为「图谱概览，明细不在手机端」。
  - `reserve` 的等级计算提前读取配置，与 `status` 使用同一阈值。
  - `GOVERNANCE_LEVEL_LABELS` 死导出删除；`governanceLevelLabel` 在硬停关闭时显示「硬停已关闭」。
  - `DEFAULT_THRESHOLDS` 与 `budgetSettings` 去重；`ChatHeader.tsx` 末尾换行。
  - JKG「立即同步」测试补充断言：不调用 `runInitTask` / `pauseInitTask`。
- **P2 未处理（建议排期）**：
  - 既有暗色对比度不足的行（本次未改动）：「＋新建会话」暗色 accent 配白字 2.54:1（`ChatScreen.tsx`）；danger 按钮白字配 #EF4444 为 3.76:1、暗色 #F87171 为 2.77:1（`Button.tsx`）；成本 Hero 小字（heroLabel 82% 白）约 4.0:1（`budget.tsx`）。
  - `providerConnectionTester.ts` 注释里的「20 元全局硬顶」（仅注释，不影响界面）。
  - 当前概览的「来源」计数是服务端全部来源，服务端没有 ACTIVE 过滤，前端不伪造。

---

## 5. 与任务书不一致、需要你知道的决策

1. **子节点 3 因 LongCat 额度用尽未能执行**（报错「Usage limit reached」，且报错前未写入文件）。经你确认，由主代理在主会话完成。
2. **提交顺序与拆分依据**：任务书的提交标题顺序与依赖顺序相反。实际顺序为先预算层、后聊天层，因为聊天预检依赖 `BudgetStatus.hardStopEnabled`。两个提交的文件集合不重叠。
3. **硬停开关是安全相关改动**：关闭后超额请求会被放行并照常计费。实现依据任务书（「可由用户显式切换」），关闭时有二次确认弹窗，并在页面和状态卡中明确提示「硬停已关闭」。请你确认是否接受这一设计。
4. **「立即同步」的含义**：按只读理解实现（刷新服务端状态与概览），不触发新的历史建图。历史建图仍在下方的建图区块中，需要时手动执行。
5. **推理强度不做模型能力门控**：选择低 / 中 / 高时，所有 OpenAI 兼容供应商都会收到 `reasoning_effort`，不支持该字段的供应商可能返回 400。任务书只要求「默认」档不发送，所以按契约实现。若需要按模型能力过滤，建议另开小任务。
6. **推理强度只保存在内存**：重启后回到「默认」。`chatStore` 没有通用的 key-value 持久化入口，加入它超出了本任务允许的范围。
7. **成本趋势窗口为近 30 天**：更早的流水不进入趋势图，但仍计入总额与累计。
8. **齿轮按钮**：项目代码中没有自绘的悬浮齿轮。底部导航的设置图标是 `gearshape`。任务书提到的 5 张真机截图没有附上，无法确认截图中齿轮的位置，很可能是 Expo Go 自带的开发工具按钮，不属于项目代码。
9. **未附截图**：任务书提到的 5 张真机截图本次未提供，因此没有做截图对照。

---

## 6. iPhone 真机点验清单（待用户执行，含亮 / 暗主题）

1. **聊天**：顶部只有标题与操作按钮；输入框上方显示模型胶囊（品牌 Logo + 模型名）与「思考：默认」；切换到低 / 中 / 高后，发送的请求正常返回（不支持的供应商可能报 400，见第 5 节第 5 条）。
2. **聊天**：点击模型胶囊进入模型选择页；绑定项目后顶部出现项目胶囊；手动输入项目标识超过 64 字符或含控制字符时给出提示，且不能提交；键盘弹出时输入框不被遮挡。
3. **成本控制**：Hero 卡的上限与已用金额一致；「自定义预算」可修改上限与阈值，非法输入（0、负数、乱序阈值）被拦截；关闭 100% 硬停时出现二次确认，确认后状态卡显示「硬停已关闭」。
4. **成本控制**：「成本趋势」在近 30 天有流水时显示柱状图，与「累计」数字一致；无流水时显示「暂无数据」。
5. **JKG（设置 → 知识图谱）**：只显示概览（ACTIVE 节点与关系、实体分布、最近同步）；「立即同步」只刷新，不会新增建图任务；页面明确说明明细不在手机端、无内置 Web 管理台（服务端 `/jkg-admin` 不存在，早先版本曾误写该地址，已修复）。
6. **设置**：冷启动直接进入设置页时，「当前人格」与「默认模型」显示真实名称（不再是「未设置」，除非确实未设置）；「运行模式」显示「真实模型」，无省略号截断。
7. **记忆**：「记忆汇总」默认收起，点击「展开」可见；整理页无「功能可用不等于…」文案。
8. **亮 / 暗主题**：依次检查四个 Tab；主按钮与发送按钮的文字清晰可读（暗色「＋新建会话」仍是已知 P2，见第 4 节）。
