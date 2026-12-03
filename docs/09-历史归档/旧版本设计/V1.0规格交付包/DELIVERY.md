# JarvisAI V1.0 技术规格交付说明

> 生成日期：2026-11-09
> 状态：架构与技术文档阶段完成。**未创建业务代码，未调用真实付费 API。**
> 适用项目：`D:\JarvisAI`

---

## 1. 交付物

| 文件 | 用途 |
|---|---|
| `JarvisAI-V1.0-Spec.zip` | 完整文档包，保留原目录结构与文件关系，适合归档、查阅、交给编程工具 |
| `JarvisAI-V1.0-Spec-Full.md` | 全部文档合并为单个 Markdown，适合上传到支持长文本的 AI 工具 |
| `JarvisAI-V1.0-Spec-Core.md` | 核心包：架构、目录、数据库、API、成本、任务清单、SQL、类型契约、风险。适合有上传大小限制的工具 |
| `DELIVERY.md` | 本说明 |

---

## 2. 压缩包内容

```
JarvisAI-V1.0-Spec/
├── DELIVERY.md
├── README.md                         项目入口
├── docs/
│   ├── PROJECT.md                    产品范围与工程红线
│   ├── CHANGELOG.md                  变更与阶段验收记录
│   └── spec/
│       ├── README.md                 规格索引
│       ├── 01-项目总体架构设计.md
│       ├── 02-工程目录结构.md
│       ├── 03-数据库设计.md
│       ├── 04-API接口设计.md
│       ├── 05-长期记忆引擎设计.md
│       ├── 06-成本控制系统设计.md
│       ├── 07-UI页面与交互规范.md
│       ├── 08-安全设计.md
│       ├── 09-测试方案.md
│       ├── 10-分阶段开发任务清单.md
│       ├── 11-第一阶段实施指令.md
│       ├── 12-技术风险与待确认事项.md
│       ├── schema/
│       │   ├── v1_init.sql           可执行数据库结构
│       │   └── verify_v1_schema.mjs  33 项数据库自检
│       └── contracts/
│           └── jarvis-contracts.d.ts 类型契约
```

---

## 3. 包含的关键内容

| 要求 | 位置 |
|---|---|
| Mermaid 系统架构图、调用链、状态机 | `01`、`03`、`05`、`10` |
| 完整工程目录结构 | `02` |
| SQLite 完整表结构、索引、外键、迁移 | `03` + `schema/v1_init.sql` |
| API 接口、流式、超时、重试、路由 | `04` |
| 类型契约（Provider、预算、路由、记忆、备份） | `contracts/jarvis-contracts.d.ts` |
| 长期记忆引擎 | `05` |
| 成本控制与预算门禁 | `06` |
| UI 页面与交互 | `07` |
| 安全设计（Key、日志、备份加密） | `08` |
| 测试方案（单元、数据库、Mock、真机） | `09` |
| 44 项分阶段任务清单 | `10` |
| P1 可执行实施指令 | `11` |
| 风险、冲突、未核实事项 | `12` |

---

## 4. 已验证结果

2026-11-09 在本机实际运行：

| 检查 | 命令 | 结果 |
|---|---|---|
| 数据库结构 | `node docs/spec/schema/verify_v1_schema.mjs` | **33 项全部通过** |
| 类型契约 | TypeScript 5.9.3 严格模式编译 | **0 error** |
| 文档结构 | 13 份 Markdown、44 个任务 | **0 问题** |
| 文档链接 | 21 份 Markdown、8 个相对链接 | **0 断链** |

环境：

- Node v24.19.0
- npm 11.17.0
- git 2.55.0.windows.5
- Node 内置 SQLite 3.53.3，FTS5 trigram 可用
- Expo SDK 目标 58，P1 时按 iPhone 上 Expo Go 实际支持版本锁定

---

## 5. 未验证事项（重要）

以下内容**没有**在 iOS 真机上验证，不能当作已完成：

1. iPhone 上的 Expo Go 是否支持 SDK 58。
2. iOS 上 expo-sqlite 的 SQLite 版本与 FTS5 trigram 是否可用。
3. `VACUUM INTO` 在 expo-sqlite 中是否可用。
4. `withExclusiveTransactionAsync` 与写队列的并发行为。
5. Expo Go 是否包含 document-picker / sharing / symbols。
6. OpenAI 的 Base URL、模型 ID、价格与参数。
7. “GPT-6 Luna / GPT-6.1 Sol”是否真实存在（OpenCode 目录中未查到后者）。
8. DeepSeek 思考 token 是否计入 `completion_tokens` 与计费。
9. EAS 免费账号能否完成 iOS 真机安装。
10. PBKDF2 210,000 轮在 Hermes 上的实际耗时。

完整清单见 `12-技术风险与待确认事项.md` 第 5 节。

---

## 6. 使用建议

1. **先读** `docs/spec/README.md` 和 `docs/spec/12-技术风险与待确认事项.md`。
2. **开发时** 从 `docs/spec/11-第一阶段实施指令.md` 开始 P1。
3. **上传给 AI 工具** 时优先用 `JarvisAI-V1.0-Spec-Full.md`；若超限用 `-Core.md`。
4. **Mermaid 图** 在 GitHub、Typora、VS Code Mermaid 插件或 <https://mermaid.live> 中渲染。
5. **SQL** 可直接用 SQLite 执行；正式接入时仍要在 iPhone 上验证一次。
6. **修改文档后** 重新运行数据库自检与 TypeScript 编译，避免 SQL、契约和文档脱节。

---

## 7. 下一步

P1 开始前需要确认：

1. iPhone 上 Expo Go 支持的 SDK 版本。
2. 是否初始化 Git 仓库并做 P1 首次提交。
3. 是否允许把脚手架从临时目录合并到 `D:\JarvisAI`（复制前会列出清单）。

确认后按 `11-第一阶段实施指令.md` 执行 P1。
