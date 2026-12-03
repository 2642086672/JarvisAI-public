# JarvisAI 2.0 · iOS-TEST-01 报告

> 唯一交付报告：Expo Go 第一轮真实设备测试（环境检查 → 自动化检查 → 服务启动 → 实机测试入口）。
> 任务编号：iOS-TEST-01｜状态：**启动成功，等待用户 iPhone 实机测试反馈**

---

## 0. 一句话结论

前端项目健康（TypeScript 零错误、依赖树完整、Jest 418 用例三跑取最差 2 失败且均为超时型波动），Expo LAN 服务与 JME 后端（局域网测试模式）均已启动并通过局域网地址验证，**iPhone 可立即扫码进入**；首轮实机测试尚未执行，全部实机项标记 NOT_TESTED；JKG / JPA 页面不存在，标记 NOT_IMPLEMENTED。

**iPhone 测试入口（二选一）**

- 扫码：`deliverables/reports/iOS-TEST-01-ExpoQR.png`（用相机扫码 → 在 Expo Go 中打开）
- 手动输入：Expo Go → *Enter URL manually* → `exp://192.168.1.4:8081`

JME 后端（记忆 / JME 管理页需要）：服务地址填 `http://192.168.1.4:8777`，API Token 在设置页手动输入（Token 只存 iOS Keychain，见 `data/.jme_token`；按项目安全规则，本报告不粘贴 Token 内容）。也可访问 `http://192.168.1.4:8777/api-test` 在页面里输入 Token 做快速连通性检查。

---

## 1. 实际执行模型

**实际执行模型：Claude（Anthropic），经 WorkBuddy 桌面端 Agent 运行。**
任务书「指定执行模型：HY4」未被执行，本报告不以 HY4 名义交付任何内容（按任务要求如实记录，不冒充）。

---

## 2. Git HEAD 与工作区状态

```
HEAD:   2d05c6834d94c005be8e5da5f0d64bf42d824955  (main)
        "chore: checkpoint P2 JMR development progress and reports"
工作区:  M jme/app/jmr/cost_policy.py          （上一任务 JMR-06-DEV-01 的改动，未提交）
        M jme/tests/test_jmr_cost_policy.py    （同上）
        ?? deliverables/reports/JarvisAI-2.0-P2-JMR-06-DEV-01-Report.md
```

前端目录（`app/`、`src/`、`tests/`）**相对 HEAD 零改动**。本轮全程未执行 git add / commit / reset / checkout / clean / stash。

---

## 3. 环境与依赖版本

| 项 | 值 |
|---|---|
| 操作系统 | Windows（本机），管理员权限 |
| Node / npm | 22.22.2 / 10.9.7 |
| Expo CLI | 58.1.19（本地） |
| Expo SDK | 58.0.0（`app.json` → expo 58.0.23） |
| React Native / React | 0.88.1 / 19.3.0 |
| TypeScript | ~6.0.3（strict + noUncheckedIndexedAccess） |
| 路由 | expo-router ~58.0.30（`main: "expo-router/entry"`，typedRoutes 已开） |
| 本机 LAN IP | 192.168.1.4（WLAN，ChinaNet-ztfb-5G，Private + Internet）—— 手机与电脑需在同一 WLAN |

依赖树 `npm ls --depth=0` 退出码 0，无 UNMET / invalid / extraneous。`npx expo install --check` 报告 **10 个 expo 系包落后于 SDK 58 期望的 patch 版本**（expo、expo-constants、expo-crypto、expo-font、expo-linking、expo-router、expo-secure-store、expo-sqlite、expo-status-bar、expo-symbols，均差 1~2 个 patch），见问题清单 I-03。

---

## 4. 前端页面清单（第一至第三阶段检查结果）

### 4.1 Tab 结构（`app/(tabs)/_layout.tsx`）

| Tab | 路由 | 实现 |
|---|---|---|
| 对话 | `(tabs)/index.tsx` → `src/features/chat/ChatScreen.tsx` | 已实现 |
| 记忆 | `(tabs)/memory.tsx`（306 行，本地 SQLite `memories` 表，非 JME） | 已实现 |
| 成本 | `(tabs)/budget.tsx`（400 行，本地 `api_usage_logs` 账本，非 JMR-06） | 已实现 |
| 设置 | `(tabs)/settings.tsx`（含 JME 连接区块） | 已实现 |

### 4.2 Stack 页面

| 页面 | 状态 | 说明 |
|---|---|---|
| `chat/[id].tsx` | 已实现 | 独立聊天窗口 |
| `conversations.tsx`（296 行） | 已实现 | 会话列表（modal） |
| `jme.tsx`（541 行） | 已实现 | JME 记忆管理：候选审批 / 记忆归档 / 恢复 / 软删除，走 JME HTTP API |
| `models/index.tsx`、`model-picker.tsx` | 已实现 | 模型元数据与选择 |
| `personas.tsx`、`personas/edit.tsx` | 已实现 | 人格列表 / 编辑 |
| `providers/index`、`[id]`、`create`、`new` | 已实现 | AI 服务商配置 |
| `backup.tsx` / `ledger.tsx` / `recovery.tsx` | **NOT_IMPLEMENTED（占位页）** | 页面本身存在，明确标注「P6 / P4 / P2 阶段开放」 |
| `+not-found.tsx` | 已实现 | 404 兜底 |
| **JKG 页面 / 入口** | **NOT_IMPLEMENTED** | 全仓无任何 `jkg` / 知识图谱路由或组件（grep 证据） |
| **JPA 页面 / 入口** | **NOT_IMPLEMENTED** | 全仓无 JPA / 主动感知路由或组件；`proactivityLevel` 仅是人格的提示词参数，不是 JPA 功能 |

### 4.3 API 基础地址与配置来源

- **无 `EXPO_PUBLIC_*` 环境变量**，无编译期 API 地址——全部通过设置页 UI 配置，写入本地 SQLite `app_settings`：
  - AI 服务商：`providers` 表（`base_url` / API Key 存 SecureStore），聊天直接从手机请求 Provider（如 `https://api.deepseek.com`）。
  - JME：设置页「服务地址 + API Token」，默认占位 `http://127.0.0.1:8777`，页面自带提示「iPhone 与 Windows 的 localhost 不同，真机通常使用局域网 IP」（`JmeSettingsSection.tsx:63-77`）。
- 后端监听：`jme/app/config.py:167-176` —— 默认 `127.0.0.1:8777`；`JME_LAN_TEST=1` 是项目文档化的受控例外（`config.py:169-173`），配 `scripts/start_lan_test.ps1` 创建 Private 范围防火墙规则。

**对 iPhone 的适配结论**：Expo 服务本身已以 LAN 模式广播 192.168.1.4 ✓；JME 后端已按正式脚本切到 0.0.0.0:8777 + Private 子网防火墙规则 ✓；AI Provider 请求由手机直连公网，无需电脑中转 ✓。

### 4.4 Expo Go 兼容性

| 项 | 判定 |
|---|---|
| SDK 58 + Expo Go | 兼容（Expo Go 当前版本支持 SDK 58；`expo config` 解析通过） |
| `expo-sqlite` + `enableFTS` 插件 | ⚠️ 该插件只影响 dev build 的 Podfile/Gradle 属性（`expo-sqlite/plugin/build/withSQLite.js`），**Expo Go 用的是内置二进制**。迁移 v001 含 `CREATE VIRTUAL TABLE memories_fts USING fts5(... tokenize='trigram')`（`v001Init.ts:273-277`），若 Go 内置 SQLite 缺 FTS5/trigram，首次建库会抛 `DatabaseMigrationError('MIGRATION_FAILED')` → 见问题清单 I-01（本轮最高风险，待实机验证） |
| `expo-symbols`（SF Symbols） | iOS 专属，真机可用 |
| `expo-secure-store` / `expo-crypto` / `expo-file-system` | Expo Go 内置，可用 |
| 首次加载速度 | Metro 首次出 bundle 实测 2m19s / 6.47 MB，**手机首次打开预计要等 1~3 分钟**，属正常现象 |

---

## 5. 自动化检查命令与结果（第二阶段）

全部使用项目已有正式命令，未删测试、未改门禁、未忽略错误。

| # | 命令 | 结果 | 结论 |
|---|---|---|---|
| 1 | `npx tsc --noEmit` | exit 0，零输出 | **PASS** |
| 2 | `npm ls --depth=0` | exit 0，无 UNMET/invalid/extraneous | **PASS** |
| 3 | `npx jest --runInBand`（全量） | **三次运行结果波动**（见 5.1） | **PASS with flaky（I-02）** |
| 4 | `npx expo config --type public` | 解析成功，SDK 58.0.0 | **PASS** |
| 5 | `npx expo install --check` | 10 个包落后期望 patch 版本 | **WARN（I-03）** |
| 6 | `npm run lint`（`expo lint`） | **未执行**：eslint / eslint-config-expo 未安装且无配置文件，首跑会交互式安装并改写 `package.json`，超出本轮授权 | **BLOCKED（I-06）** |
| 7 | `node scripts/check-secrets.mjs` | exit 1，3653 命中（测试假 token / 研究文档 / 模型 tokenizer 文件，与 11-16 上传审计结论一致；较当时 3652 多 1，建议复核） | **已知基线（I-07）** |
| 8 | JME HTTP 集成测试（对真实后端）`JME_TEST_TOKEN=<token> npx jest tests/integration/jmeHttp.test.js` | **3 passed / 1 failed**：失败项是断言 `schema_version === 5`，真实服务器已迁移到 v6 | **FAIL（I-05，测试断言过时，非产品缺陷）** |
| 9 | 后端接口契约抽查（curl） | `/health` 200（schema v6）；带 Token 取记忆 200；无 Token 401 | **PASS** |

### 5.1 Jest 全量波动实录（I-02 证据）

| 运行 | 结果 | 失败项 |
|---|---|---|
| 第 1 次 | 2 failed / 416 passed / 4 skipped | `providerEditScreen.test.tsx` 2 例（`getByLabelText('Base URL')` 找不到） |
| 第 2 次 | 1 failed / 417 passed / 4 skipped | `settingsScreen.test.tsx` 1 例（超时 5000ms） |
| 第 3 次 | 0 failed / 418 passed / 4 skipped | — |
| 单文件隔离重跑 | `settingsScreen` 2/2 通过、`providerEditScreen` 7/7 × 2 次通过 | — |

结论：失败均为**全量负载下的时序型波动**（超时 / 异步渲染未就绪），不是稳定缺陷；4 个 skipped 全部来自 `tests/integration/jmeHttp.test.js` 的 `itIfServer`（未提供 `JME_TEST_TOKEN` 时按设计跳过），不是违规 skip。

---

## 6. Expo Go 启动结果（第三阶段）

| 项 | 结果 | 证据 |
|---|---|---|
| 启动方式 | `npx expo start --lan`（未执行 `expo run:ios`，无 Xcode / 原生编译） | — |
| Metro 状态 | `packager-status:running`，监听 `0.0.0.0:8081` + `[::]:8081`（PID 12748） | `netstat` |
| LAN manifest | `curl -H "expo-platform: ios" http://192.168.1.4:8081/` → **200**，`launchAsset.url` 指向 `http://192.168.1.4:8081/...entry.bundle?platform=ios...` | 09:56 实测 |
| iOS bundle 编译 | **HTTP 200，6.47 MB**（Hermes，首次 2m19s）——可编译、可加载 | 09:59 实测 |
| 二维码 | `deliverables/reports/iOS-TEST-01-ExpoQR.png`（内容 `exp://192.168.1.4:8081`，由 Expo 官方渲染器输出栅格化生成） | — |
| Windows 防火墙 | 已有 `Node.js JavaScript Runtime` 入站 Allow 规则（Private 生效），无需新增 | 规则清单 |

**启动结论：PASS。** 服务保持运行，等待手机扫码。

---

## 7. JME 后端启动结果（手机可连）

| 步骤 | 结果 |
|---|---|
| 回环验证（`python -m app`，127.0.0.1:8777） | `/health` 200（schema v6）、带 Token 记忆接口 200、无 Token 401 |
| 正式 LAN 脚本 `scripts/start_lan_test.ps1 -IpAddress 192.168.1.4 -Subnet 192.168.1.0/24` | 第 1、2 次失败（宿主环境 `HTTPS_PROXY` 与 `https_proxy` 大小写重复 → .NET 环境字典冲突，见 I-04）；**第 3 次成功**：防火墙规则 `JME-LAN-TEST-8777` 创建成功（Private、TCP 8777、RemoteAddress 192.168.1.0/255.255.255.0） |
| 脚本内启动的服务进程 | 被工具会话回收（Start-Process 子进程随 PowerShell 会话结束被终止）——**改用持久后台任务以 `JME_LAN_TEST=1` 启动**，效果等价于脚本的受控例外（同一配置开关，`config.py:169-173`） |
| 最终状态 | `0.0.0.0:8777` LISTENING（PID 4436）；`http://192.168.1.4:8777/health` → 200；带 Token 200；无 Token 401；防火墙规则已核实存在且范围为 `192.168.1.0/255.255.255.0`、Private |
| 测试结束后的还原 | 运行 `powershell -ExecutionPolicy Bypass -File .\scripts\stop_lan_test.ps1` 删除规则并恢复仅回环绑定 |

**没有伪造任何“启动成功”**：以上每一步失败都如实记录（I-04），最终可达性由 curl 从局域网地址实测确认。

---

## 8. iPhone 实机测试状态（第四阶段）

**当前全部 NOT_TESTED** —— 已具备全部前置条件，等待你在手机上操作并把现象反馈回来。下表即本轮建立的标准测试清单，反馈时按编号回报即可。

### A. 应用启动与首页

| 编号 | 检查项 | 状态 |
|---|---|---|
| A-1 | Expo Go 成功加载（首次 1~3 分钟属正常） | NOT_TESTED |
| A-2 | 无白屏 / 崩溃 / 资源错误（**若启动即报数据库迁移错误 → I-01 FTS5 命中，请截图**） | NOT_TESTED |
| A-3 | 页面布局 / Tab 导航 | NOT_TESTED |
| A-4 | 刘海屏 / 安全区域 / 键盘避让 | NOT_TESTED |

### B. 聊天页面

| 编号 | 检查项 | 状态 |
|---|---|---|
| B-1 | 输入框 / 发送按钮 / 加载态 | NOT_TESTED |
| B-2 | 真实 API 请求与回复（**需先在设置 → 服务商里配置真实 Provider 与 Key**；不得用 mock 冒充） | NOT_TESTED |
| B-3 | 会话上下文 / 长文本滚动 | NOT_TESTED |
| B-4 | 断网时的错误提示 | NOT_TESTED |

### C. 设置页面

| 编号 | 检查项 | 状态 |
|---|---|---|
| C-1 | 设置读取 / 保存 / 状态同步 | NOT_TESTED |
| C-2 | 主题切换（自动化已覆盖逻辑，实机看渲染） | NOT_TESTED |
| C-3 | JME 区块：地址 `http://192.168.1.4:8777` + Token → 连接状态应显示「已连接」 | NOT_TESTED |
| C-4 | 账号与权限入口 | NOT_IMPLEMENTED（当前无此功能） |

### D. 记忆页面

| 编号 | 检查项 | 状态 |
|---|---|---|
| D-1 | 本地记忆列表 / 分类 / 搜索 / 详情 / 添加编辑（本地 SQLite，非 JME 权威底座） | NOT_TESTED |
| D-2 | `jme.tsx` JME 管理页：候选列表 / 审批 / 归档（依赖 C-3 连接成功） | NOT_TESTED |
| D-3 | 记忆审批边界（原始记忆不直接入正式库） | NOT_TESTED |

### E. JKG 页面或入口

| 编号 | 检查项 | 状态 |
|---|---|---|
| E-1 | 实体 / 关系 / 图谱展示 | **NOT_IMPLEMENTED**（无页面、无入口、无数据契约，全仓 grep 零命中） |

### F. JPA 页面或入口

| 编号 | 检查项 | 状态 |
|---|---|---|
| F-1 | 建议卡片 / 审批 / 权限等级 | **NOT_IMPLEMENTED**（人格「主动程度」仅是提示词参数，非 JPA 功能；L0–L2/L3–L5 边界无对应实现可验） |

### G. 成本控制页面

| 编号 | 检查项 | 状态 |
|---|---|---|
| G-1 | 成本页打开 / 空数据表现（无 API 调用时 `api_usage_logs` 为空） | NOT_TESTED |
| G-2 | 调用真实 Provider 后成本累计与展示 | NOT_TESTED |
| G-3 | 与 JMR-06 的关系 | **NOT_IMPLEMENTED**：JMR-06 只是离线判断模块，未接入生产服务、未启用 AP-08；成本页数据来自前端本地账本（`src/services/budget/*`），**页面上的日/月展示不等于 JMR-06 日/月预算，本报告不宣称两者已打通** |

---

## 9. 问题清单（含复现步骤与修复建议）

| ID | 优先级 | 问题 | 证据 / 复现 | 修复建议 |
|---|---|---|---|---|
| I-01 | **P1** | Expo Go 内置 SQLite 可能缺 FTS5/trigram，导致首启迁移失败（`v001Init.ts:273` `CREATE VIRTUAL TABLE memories_fts USING fts5`）。`enableFTS` 插件只作用于 dev build，对 Expo Go 无效 | 实机首启若报 `DatabaseMigrationError: MIGRATION_FAILED` 即命中。电脑端无法预判，只能真机验证 | 若命中：短期给迁移加 FTS 探测降级（无 FTS 时跳过 fts 表 + 搜索走 LIKE 路径，代码已区分 `<3 字符走 LIKE`）；长期走 dev build。**本轮未改代码** |
| I-02 | P2 | 前端测试全量运行不稳定：三跑 2/1/0 failed，均为超时/渲染时序；单文件隔离全过 | §5.1 三次实录 | 给两个易超时用例加显式 timeout 或拆分重资源 setup；不建议放宽断言 |
| I-03 | P2 | 10 个 expo 系包落后 SDK 58 期望 patch 版本 | `npx expo install --check` 输出 | 择机 `npx expo install --fix`（会改 package.json + lockfile，需单独授权，本轮未执行） |
| I-04 | P2（环境） | WorkBuddy 宿主进程环境同时含 `HTTPS_PROXY` 与 `https_proxy`，`start_lan_test.ps1` 内 `Start-Process` 构建子进程环境时抛 `Item has already been added`，脚本两次失败并自动清理防火墙规则 | 本报告 §7 第 2 行；`data/jme-lan-test.verify.log` 留有证据 | 非项目代码问题。工作区规避：启动前在同一会话清除代理变量；项目侧可考虑在脚本里过滤大小写重复键 |
| I-05 | P3 | `tests/integration/jmeHttp.test.js:67` 断言 `schema_version === 5`，服务器已是 v6 → 真实联调 3 passed / 1 failed | §5 第 8 行 | 测试所有者把断言改为读当前版本或 ≥5；本轮不修改 |
| I-06 | P3 | ESLint 未安装、无配置文件；`npm run lint` 首跑会交互式安装并改写 `package.json` | `node_modules` 无 eslint；根目录无 eslint 配置 | 单独批次执行 `npx expo lint` 初始化，纳入 CI |
| I-07 | P3 | `check-secrets` 3653 命中（测试假 token / 研究与报告文档 / bge 模型 tokenizer 文件），较 11-16 上传审计的 3652 多 1 | `node scripts/check-secrets.mjs`；命中分布已抽查，无真实凭据 | 上传 GitHub 前复跑一次审计，确认增量来源 |
| I-08 | P3 | 手机端 JME 默认地址 `127.0.0.1:8777` 不可用（localhost 语义不同） | `JmeSettingsSection.tsx:63` 占位值 | 无需改代码：设置页已有提示文案，真机上手动改 `http://192.168.1.4:8777` 即可 |

---

## 10. 未完成事项

1. 全部实机测试项（A/B/C/D/G）——等待用户操作反馈（§8）。
2. ESLint 检查——BLOCKED（I-06，需授权先初始化）。
3. `expo install --fix` 依赖对齐——未执行（会改 package.json）。
4. I-01 的 FTS5 兼容性只能实机确认，无法在本机证伪。

## 11. 风险与下一阶段建议

- **最大风险是 I-01**：如果手机首启白屏 + 数据库迁移报错，即为 FTS5 问题；请把报错截图发我，降级方案已想好（探测 + LIKE 回退，改动集中在 `migrate.ts` / `memoryRetrievalService`）。
- 手机与电脑必须在同一 WLAN（ChinaNet-ztfb-5G）；若公司/访客网络隔离设备，Expo 与 JME 都会连不上——那不是代码问题。
- 反馈时按 §8 编号报现象即可（例：A-2 白屏截图、B-2 发消息无响应、C-3 显示「鉴权失败」），我按编号定位。
- 实测通过不代表最终 iOS 验收：Expo Go 结果 ≠ 原生 dev build 结果 ≠ TestFlight/上架验收。

## 12. 本轮未修改文件声明

- **源代码 / 配置 / 测试 / 门禁：零修改**（`app/`、`src/`、`tests/`、`jme/` 相对 HEAD 无 diff；本轮新增只有 2 个交付文件：本报告 + 二维码 PNG）。
- 系统级变更 2 项，均经你确认且可一键还原：① 防火墙规则 `JME-LAN-TEST-8777`（Private、192.168.1.0/24、由项目正式脚本创建，`stop_lan_test.ps1` 撤销）；② JME 服务以 `JME_LAN_TEST=1` 运行（项目文档化开关，`stop_lan_test.ps1` 停止后恢复仅回环）。
- 未触碰：生产后端安全代码、P0 Gate、生产数据库、数据库 Schema/Migration、p1_tasks、AP-08、CostGovernor、JMR-01/02/05/06/07 既有裁定、语音系统、跨应用主动感知。
- Git：未 add / commit / reset / checkout / clean / stash。

## 13. 实际执行模型（重申）

Claude（Anthropic）/ WorkBuddy Agent；指定模型 HY4 未使用。

---

*报告生成：2026-11-16 10:15 (GMT+8)。两个开发服务仍在运行：Expo（PID 12748，`exp://192.168.1.4:8081`）、JME LAN 模式（PID 4436，`http://192.168.1.4:8777`，防火墙规则限 Private + 192.168.1.0/24）。*
