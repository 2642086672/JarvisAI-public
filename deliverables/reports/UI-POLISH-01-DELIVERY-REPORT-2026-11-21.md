# UI-POLISH-01 交付报告（4 Tab 苹果风浅蓝紫视觉重构）

- 任务编号：UI-POLISH-01
- 仓库：`D:\JarvisAI`，分支 `main`
- 基线：`c928df8`（回退点 tag `pre-ui-polish-01` → `c928df8`，仅本地）
- 交付提交（本地，已完成）：
  - `f0e3214` feat(ui): upgrade Apple-style theme tokens and shared UI primitives
  - `d87691e` feat(ui): polish Cost and Memory tabs with real data cards
  - `c26800b` feat(ui): polish Chat, Settings, and bottom tab bar with MCE polish
- 状态：**代码、门禁、三个原子提交已完成；推送未完成**（两次 `git push origin main` 均因 github.com 网络不可达失败，远端未更新，见第 6 节）。

---

## 1. 一键回退

回退三个提交（不改写历史，推荐）：

```powershell
git -C D:\JarvisAI revert --no-commit c26800b d87691e f0e3214; git -C D:\JarvisAI commit -m "revert: roll back UI-POLISH-01 visual redesign"
```

按层局部回退：分别只 revert `c26800b`（聊天 / 设置 / 导航）、`d87691e`（成本 / 记忆）或 `f0e3214`（底座 / 依赖）。

本地回退到基线：`git -C D:\JarvisAI tag` 中的 `pre-ui-polish-01` 指向 `c928df8`。任何回退都不触碰数据库、记忆、服务商配置或 API Key。

---

## 2. 门禁结果（串行实跑）

| 门禁 | 命令 | 结果 |
|---|---|---|
| 类型检查 | `npx tsc --noEmit` | exit 0，0 错误 |
| 前端全量单测 | `npx jest --runInBand` | `Test Suites: 1 skipped, 96 passed`；`Tests: 4 skipped, 942 passed, 0 failed` |
| iOS bundle 静态构建 | `npx expo export --platform ios --output-dir %TEMP%\ui-polish-01-bundle --clear` | exit 0，1350 个模块，`entry-*.hbc` 生成 |
| 零越界 | `git diff --name-only pre-ui-polish-01 -- jme src/services/database` | 无输出（零改动） |
| 数据库不变 | `jme\data\jme.db` SHA-256 | `0354CE4DD5C7EC7BC001755F9C2F999CBDF9E794B4D3C009212343B59CF8F73A`，与门禁前一致 |
| 空白与行尾 | `git diff --check`（`core.whitespace=cr-at-eol`） | exit 0 |
| 凭据形态扫描 | `git diff -G ...`（选项在 `--` 之前） | 无命中 |

4 个跳过用例是仓库既有基线，不是本次新增。

---

## 3. 三个原子提交内容

**`f0e3214` 底座与依赖**
- `src/constants/theme.ts`：亮色浅蓝紫（画布 `#F4F7FC`、卡片白、细边 `#E6ECF8`、品牌渐变 `#3B82F6 → #6366F1`）与暗色协调色板（画布 `#0B1020`、卡片 `#161C2E`）；`radii.card = 18`；`cardShadow`；`iconTones`。
- `src/components/ui/`：新增 `IconBadge`、`GradientCard`；`Card`、`Row`（可选 `icon`）、`Button`（`gradient` 变体）、`ProgressBar`（`brand` tone）、`SegmentedControl`（`underline` 外观）向后兼容扩展；`GroupedSection` 升级卡片风格。
- `package.json` / `package-lock.json`：新增 `expo-linear-gradient ~58.0.4`（SDK 58 匹配版本，Expo Go 开箱即用，无需原生重编）。

**`d87691e` 成本与记忆 Tab**
- 成本：蓝紫渐变 Hero 预算卡（真实 snapshot）；月度趋势只由真实流水按本地日期派生，无数据显示空状态，不补零、不造曲线；策略状态卡按真实状态着色；今日 / 昨日 / 日均明细卡。
- 记忆：白色圆角卡 + 按类型着色的 `IconBadge`；下划线分类 Tab，选项来自真实 `JmeMemoryType`；底部主按钮「候选审批 / JMR 审核」跳转既有审核入口；JKG 入口只读。**没有「添加记忆」按钮**（当前没有真实创建能力）。

**`c26800b` 聊天、设置与底部导航**
- 底部导航：「聊天 / 记忆 / 成本控制 / 设置」，蓝紫选中态。
- 聊天欢迎态：时间问候（不写死人名）；快捷提问胶囊；真实状态概览卡（JMR 待审、今日预算进度、当前绑定项目）。已移除「已接入真实模型 · 测试预算」文案。
- 设置：本地优先状态头卡（真实 Persona、JME/JKG 连接状态、默认模型）；分组只保留真实入口（模型服务商、JME/JKG、外观与主题、隐私、关于/开源许可）。
- P2-10：项目目录打开选择面板时才拉取，挂载时不发请求；序列号防串味保留。
- P2-5：手动输入项目标识校验，长度上限 64 与后端 `MAX_PROJECT_ID_LENGTH` 一致，控制字符规则与后端一致，失败给中文提示且不提交。
- `WELCOME_SUGGESTIONS` 迁到 `src/constants/welcome.ts`，聊天 Tab 不再依赖 `demo.ts`。

---

## 4. 只读审查（Qwen4 Max，medium）结论与处理

- P0：0 项。
- P1（进入门禁前必须修）：2 项，**已修复并通过门禁**：
  1. `app/(tabs)/settings.tsx` 使用了不存在的 `typography.headline`（会打破 typecheck）→ 改为 `typography.title2`。
  2. `WelcomeState.tsx` 引用 `@/constants/demo` → 常量迁出到 `src/constants/welcome.ts`。
- P2：9 项，**未在本次修复**，见第 5 节。

审查确认的红线：`jme/` 与数据库零改动；无假账号、假退出、假提醒、假金额；记忆页主按钮不直写记忆；`B-1` fail-closed 与聊天 fail-open 未被削弱；JKG 默认 `status=ACTIVE` 未变；Capture 提示条不自动批准、不直写；P2-10 与 P2-5 实现与后端约束一致；既有 Jest 只新增 `await` 或增强断言，未弱化红线断言。

---

## 5. 未关闭的 P2（后续排期）

| 编号 | 事项 | 位置 | 说明 |
|---|---|---|---|
| P2-1 | 暗色 accent `#60A5FA` 与白字对比度 2.54:1 | `theme.ts` 暗色 `accent`；primary Button、发送按钮、「新建会话」、picker「绑定」 | 本次引入的回归，建议优先 |
| P2-2 | 品牌渐变端色与白色小字对比度不足 4.5:1 | 成本 Hero 小字、渐变按钮、用户气泡 | 建议加深渐变端色或加大字号 |
| P2-3 | 亮色 accent 小字对比度约 3.3–3.6:1；亮色 `textTertiary` 恰为 4.50 | underline 选中态、secondary Button | 文字可读，但未达 AA 小字标准 |
| P2-4 | 设置页冷启动显示「未设置」 | `settings.tsx`；`personaStore` / `providerStore` 只在对应管理页 hydrate | 诚实展示但信息不全，建议挂载时幂等 hydrate |
| P2-5 | 聊天欢迎卡「JMR 待审」「预算」冷启动为「—」 | `ChatScreen.tsx`；store 仅在对应 Tab 打开后刷新 | 诚实展示，信息价值低 |
| P2-6 | 项目选择面板无键盘避让 | `ProjectPickerSheet.tsx`（基线同样缺，非本次删除） | iOS 键盘可能遮住手动输入行 |
| P2-7 | 记忆卡「修改 / 遗忘」触达高度 36 < 44 | `JmeMemoryCard.tsx` | 可用性 |
| P2-8 | 趋势取「最近 7 个有数据的日」，非连续 7 天 | `budget.tsx` | 文案可更精确 |
| P2-9 | 杂项：部分文件缺尾部换行；`MemoryCard.tsx` 已重新样式但全仓无引用（死代码）；`budget.tsx` 有「20 元预算」历史注释（基线即有） | 多处 | 不阻塞 |

另外：
- `src/constants/demo.ts` 的 `createDemoMemories` / `createDemoCostSummary` 与 `src/stores/memoryStore.ts` 仍是死代码，4 个 Tab 已不引用，本次未删除。
- `app/backup.tsx`、`app/ledger.tsx`、`app/recovery.tsx` 的「P1 / P2 / P4 / P6 阶段开放」占位文案不在 4 个 Tab 内，本次未改动，待决定。

---

## 6. 推送状态

- `git push origin main` 第一次返回 `Connection was reset`，第二次返回 `Failed to connect to github.com:443`，远端 `main` 未更新。
- 本地 HEAD：`c26800be1c91192a994bb23a7c9300a57eb22208`，`pre-ui-polish-01` 指向 `c928df857c3c7f9a0ca9a6b1eba037b2590c1ae7`，工作区只剩既有的三项未提交内容，没有遗漏。
- 网络恢复后执行 `git -C D:\JarvisAI push origin main`，再用 `git -C D:\JarvisAI ls-remote origin refs/heads/main` 确认远端等于 `c26800b`。在远端确认前，本任务不标记为推送完成。

---

## 7. iPhone 真机 4 Tab 视觉点验清单（待用户执行，含亮 / 暗双主题）

1. **聊天**：空会话欢迎态显示时间问候、快捷胶囊与状态概览卡；概览中的「待审」「预算」「项目」是否与真实数据一致（冷启动可能为「—」，属正常）。
2. **聊天**：绑定项目后顶部出现项目胶囊；打开项目选择面板时才发起拉取；手动输入超过 64 字符或含控制字符时给出提示且不能提交。
3. **成本控制**：Hero 卡金额与成本记录一致；趋势在无记录时显示空状态；策略卡颜色随状态变化（硬停为红色）。
4. **记忆**：分类 Tab 切换正常；卡片图标颜色按类型区分；底部按钮跳到候选审批 / JMR 审核，没有添加记忆按钮。
5. **设置**：头卡显示真实 Persona、JME/JKG 状态、默认模型；没有账号头像、没有退出登录；主题切换后亮 / 暗都可读，文字清晰。
6. **暗色模式**：依次检查四个 Tab，留意白色按钮文字与发送按钮的可辨认度（对应 P2-1）。
7. **底部导航**：标签为「聊天 / 记忆 / 成本控制 / 设置」，选中态为蓝紫。
