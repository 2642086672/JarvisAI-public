# 交接报告：清理公开文件树中的本机路径与账户名

- 分支：`chore/scrub-local-paths`，基线 `main` @ `6f3df81`
- 记录日期：2026-12-04
- 交接对象：执行清理的 AI 或工程师，以及仓库负责人
- **当前状态：分支已建立，工作区 0 改动，尚未做任何替换，未推送。**
- 预计工作量：约 30–60 分钟，取决于是否需要逐个核对代码文件与运行测试。

---

## 0. 不可违反的约束

1. **不得直接推送或修改 `main`。** 只能推送本分支，并开 PR 指向 `main`，由负责人在 GitHub 上审核后合并。
2. **不改写历史。** 不 rebase 已公开的提交，不 force push。
3. **敏感词表不入库。** 本机用户账户名、私有备份目录名、个人下载目录名、其他项目目录名等，由负责人在仓库外提供（环境变量或仓库外文件）。这些词不得出现在仓库文件、提交信息、PR 描述或本报告里。
4. 不得出现令牌、密钥、本机绝对路径、个人用户名、局域网地址。
5. 不得改动 `desktop/`、`src/`、`app/`、`tests/` 下的 TypeScript / JavaScript 文件。本次范围内不应出现它们的改动。

---

## 1. 目标

把 `main` 既有文件树中的本机绝对路径与账户名替换为占位符，使公开文件树满足红线，并且不破坏任何运行时行为与测试。

**注意：这只能清理未来的文件树。** `main` 的历史提交中仍含旧内容；公开仓库页面显示有 2 个 fork，已 fork 的副本也保留旧内容。彻底清除需要单独授权的历史改写，超出本次范围。

---

## 2. 范围

以下是 `main` 既有文件中，宽规则命中的候选文件，共 **178 个**。候选中包含通用英文 `Administrator` 的误报（例如代码标识符、英文提示语），实际需要修改的文件以严格规则扫描结果为准。

| 区域 | 候选数 | 说明 |
|---|---|---|
| `docs/` | 136 | 文档、报告、审计记录 |
| `deliverables/` | 30 | 报告、分析 JSON、证据 XML、历史工具脚本 |
| `jme/` | 4 | 含种子数据与 PowerShell 测试脚本（需人工处理） |
| `pc-bridge/` | 3 | 代码与 README（需人工处理） |
| 仓库根目录 | 5 | `DEVELOPMENT-HANDOFF.md`、`JARVISAI_MASTER_STATUS.md`、`JMR-HISTORICAL-62-DETAILS.csv`、`SMALL-ISSUES-BACKLOG.md`、`open-expo-jme.ps1`（最后一个仅为通用英文用语，通常无需修改） |

按严格规则，只看「盘符 + Users + 账户名」这一种形式，命中的文件约 21 个，可以用来复现核对。

---

## 3. 替换规则（机械替换，只改匹配到的片段）

| 类别 | 匹配形式（示意） | 替换为 |
|---|---|---|
| 用户目录 | 盘符 + `Users` + 账户名或 8.3 短名 | `<HOME>` |
| macOS 用户目录 | `/Users/` + 账户名 | `<HOME>` |
| 仓库根目录 | 盘符 + 仓库目录名 | `<REPO>` |
| 仓库变体 | 盘符 + 仓库目录名 + `-` 后缀 | `<REPO_VARIANT>` |
| 私有备份目录 | 盘符 + 私有目录名 | `<PRIVATE_DIR>` |
| 个人下载目录 | 盘符 + 下载目录名（中文） | `<DOWNLOADS>` |
| 其他项目目录 | 盘符 + 项目目录名 | `<OTHER_PROJECT>` |
| 工具目录 | 盘符 + 工具目录名 | `<TOOLS_DIR>` |
| 探针 / 临时目录 | 盘符 + 探针目录名 | `<PROBE_DIR>` |
| 裸账户名 | 账户名单独出现 | `<user>` |
| 裸 8.3 短名 | 账户名的 8.3 短名单独出现 | `<USER>~1` |

执行要求：
- 只替换匹配到的片段，保留后面的分隔符与子路径。例如 `盘符:\<仓库目录>\jme\data` 替换为 `<REPO>\jme\data`。
- 盘符后的分隔符可能是 `\`、`/`、`\\`（代码字符串中的转义）或 `//`。规则必须覆盖这些形式。
- 账户名作为通用英文单词出现时（例如 `Test-Administrator`、`WindowsBuiltInRole::Administrator`、英文提示语 "Administrator rights"），**不是**账户名，不替换。
- 读写文件使用 .NET `System.IO.File` 配合 `UTF8Encoding($false)`，保持无 BOM 与原有换行。**不要用 Windows PowerShell 5.1 的 `Set-Content` 默认编码**，它会把中文写成 ANSI。

---

## 4. 明确保留（不改）

- 通用示例路径：`C:\Program Files`、`C:\Other\…`、`C:\dir\…`、`C:\Tools\…`、`/tmp/…`、测试夹具中的虚构路径（如 `*\fake-profile`）、`C:\x`。
- 带省略号的占位路径：`C:\...`、`C:/Users/.../…`。
- 正则片段与语法示例，例如包含 `/Users/[A-Za-z]{3` 或 `s:/@]+:` 的字符串。
- 代码标识符与通用用语中的 `Administrator`：`Test-Administrator`、`WindowsBuiltInRole::Administrator`、"Administrator rights"、`open-expo-jme.ps1` 中的管理员说明。
- 中文"管理员"用语。

---

## 5. 需要人工处理的文件（不能只靠机械替换）

### 5.1 `pc-bridge/adapters/opencode.py`（运行时默认路径）
- **现状**：`DEFAULT_CLI` 写死了用户目录下的 OpenCode CLI 路径。该常量在 `OpenCodeAdapter.__init__` 中作为最后的回退使用。
- **改为**：
  ```python
  DEFAULT_CLI = os.path.expandvars(r"%LOCALAPPDATA%\Programs\ai.opencode.desktop\resources\opencode-cli.exe")
  ```
  `os` 已在该文件中导入；环境变量 `OPENCODE_CLI` 仍然优先，行为不变。
- **原理**：在 Windows 上 `LOCALAPPDATA` 指向同一个目录，运行时行为与原来一致，且仓库中不再出现账户名。
- **验证**：`pc-bridge` 测试应为 69 passed、1 skipped；`pc-bridge/tests/test_workspaces_and_adapter.py` 中断言 `"opencode-cli.exe"` 出现在 `cli_path` 中，应仍然成立。

### 5.2 `pc-bridge/README.md`
- 环境变量表中的默认路径：改为 `%LOCALAPPDATA%\Programs\ai.opencode.desktop\resources\opencode-cli.exe`。
- `config.json` 示例中的工作区路径：改为通用示例 `C:\\path\\to\\workspace`。

### 5.3 `pc-bridge/security.py`（docstring）
- 注释中的 8.3 短名示例改为 `<USER>~1`。只改注释，不影响逻辑。

### 5.4 `jme/scripts/test_lan_script_safety.ps1`（测试夹具）
- **现状**：mock 进程列表中写死了一条盘符形式的 venv 路径，用于构造 `CommandLine` 与 `ExecutablePath`。
- **改为**：与 `jme/scripts/start_lan_test.ps1` 第 25–26 行的推导方式保持一致：
  ```powershell
  $venv = Join-Path (Resolve-Path (Join-Path $PSScriptRoot '..')).Path '.venv\Scripts\python.exe'
  ```
- **原理**：该测试把包装脚本写在真实脚本的同一目录下，因此 `$PSScriptRoot` 与生产环境解析结果一致。
- **验证**：在 `jme` 目录下按脚本头部注释运行 `powershell -ExecutionPolicy Bypass -File .\scripts\test_lan_script_safety.ps1`，期望输出中所有断言均为 `PASS`。**本轮未运行。**

### 5.5 `jme/app/data/initial_memories.json`（种子数据）
- **现状**：第 161 行附近一条记忆的 `content` 字段中含盘符形式的项目根目录。
- **改为**：`项目路径为本机仓库根目录。`（语义保留，不含路径）。注意 JSON 字符串仍需保持有效。
- **影响**：该条的 `content_hash` 随之变化。若该条已导入过用户的 JME 库，再次导入会新增一条重复记录。**必须由人工处理旧条目，不要自动删除。**
- **验证**：`jme/tests/test_initial_import.py` 断言 `total == 29` 与 `content_hash` 非空，应保持通过。**本轮未运行**，如环境不可用请在 PR 中注明。

### 5.6 `deliverables/analysis/*.json`（JME 记忆导出快照）
- 可以做路径层面的机械替换。
- **风险**：这些文件是 JME 记忆导出快照，**可能包含个人记忆内容**。本轮只做路径层面的检查，没有做内容审查。
- **决策权在负责人**：保留、脱敏后保留，或移出仓库。**在负责人决定之前，不要删除这些文件。**

### 5.7 `deliverables/analysis/tools/*.py`、`deliverables/evidence/**/*.py`、`deliverables/evidence/**/*.xml`
- 机械替换即可。这些是历史工具与测试报告。替换后不保证仍能执行；如需执行，应改为相对于仓库推导路径，并单独说明。

---

## 6. 执行步骤

1. 向负责人取得敏感词表，只放在环境变量或仓库外文件中。
2. 在分支工作区执行**严格规则**扫描，列出命中的文件与行号，只用于核对，不提交。
3. 对第 2 节中的文档、报告、数据做机械替换（第 3 节规则）。
4. 按第 5 节逐个手工修改代码与种子数据。
5. 复扫：严格规则命中为 0。第 4 节的保留项不计入。
6. 静态校验：
   - 修改过的 `*.json` 必须可解析。
   - 修改过的 `*.py` 执行 `python -m py_compile`。
   - `git diff --name-only` 中不得出现 `*.ts`、`*.tsx`、`*.js`。
   - `git diff --stat` 必须与第 2 节一致，不得有范围外文件。
7. 运行测试（环境可用时）：
   - pc-bridge：`python -m pytest pc-bridge\tests --tb=short`，期望 69 passed、1 skipped。
   - jme：`jme/tests/test_initial_import.py`，期望通过。
   - PowerShell 安全测试：见 5.4 节。
8. 提交：一个提交，标题示例 `chore(security): replace machine-local paths and account names with placeholders`。提交正文不得包含敏感词。
9. 推送 `chore/scrub-local-paths`，开 PR 指向 `main`。**不得直接推送 `main`。**
10. 在 PR 描述中附第 6 步的校验结果。逐项写实际输出；没有运行的写 `NOT RUN`，并说明原因。

---

## 7. 验收标准

- 严格规则在整个文件树上的命中为 0（保留项除外，且需在 PR 中列出清单）。
- 第 5 节的各项修改全部完成；相关测试按期望通过，或明确标注 `NOT RUN` 及原因。
- 没有范围外改动；没有历史改写；没有直接改动 `main`。
- 提交与 PR 描述中不含敏感词、令牌或本机路径。

---

## 8. 不在本次范围（需负责人单独决定）

1. **历史改写**：已公开的提交中仍有旧内容。改写历史需要单独授权，且 fork 副本无法被远程清除。
2. **`deliverables/analysis/*.json` 的内容审查**：判断其中的个人记忆内容是否需要移出仓库。
3. **功能分支 `feat/v2-unified-desktop-jme` 的推送**：必须等本 PR 合并入 `main` 之后，将 `main` 合并进功能分支，重新扫描为 0，才能推送。

---

## 9. 回滚

- **合并前**：关闭 PR，删除分支即可。`main` 不受影响。
- **合并后**：对合并提交执行 `git revert`，不改写历史。

---

## 10. 当前状态快照

- 基线 `main`：`6f3df81`，与 `origin/main` 相同。
- 分支 `chore/scrub-local-paths`：`6f3df81`，工作区 0 改动，未推送。
- 已知事实：
  - 功能分支 `feat/v2-unified-desktop-jme` 中由 win 分支合并带入的 4 处候选命中，3 处已修复、1 处为误报；不属于本分支的工作。
  - 远程仓库页面显示为公开仓库，有 2 个 fork。
  - 本交接报告只使用占位符，不含敏感词。
