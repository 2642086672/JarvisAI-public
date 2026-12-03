# JKG-INT-03 · 阶段报告

> 阶段：JKG-INT-03（JKG 只读 API + iOS 知识图谱管理面板）
> 状态：**实现完成，主 Agent 待验收**
> 说明：本报告只记录本轮实际执行的动作与实测输出。文中出现的一切测试数字均来自
> 临时数据库上的自动化测试，**不构成生产环境验证**。

---

## 1. 完成内容

### 1.1 后端

| 交付物 | 说明 |
| --- | --- |
| `jme/app/jkg/governance.py` | 出口脱敏。纯函数，无 I/O，复用 `app/jmr/sensitive.py::evaluate()` |
| `jme/app/schemas/jkg.py` | Pydantic 请求/响应模型，含 `total: int \| None` 的 JKG 专用 page meta |
| `jme/app/api/routes/jkg.py` | 7 个只读端点，全部 `GET` |
| `jme/app/main.py` | 追加 `jkg_router` 注册（函数体内延迟导入），其余注册顺序未动 |
| `jme/tests/test_jkg_api.py` | 47 个用例，覆盖关闭态 / 未就绪 / 空图 / 有数据 / 多来源 / 隐私 / 校验 / 边界 / 鉴权 |

关键设计决定：

1. **`PageMeta.total` 不能复用 `schemas/common.py`。** 项目现有的 `PageMeta.total`
   是 `int`（非空）。JKG 的 `valid_only` 扫描被截断时真实总数**未知**，
   按规范必须以 `null` 下发。因此 `jme/app/schemas/jkg.py` 定义了独立的
   `JkgPageMeta`（`total: Optional[int]`），列表信封是该模型的组合，而不是
   `build_page_meta`。这是刻意偏离范本的地方，理由写在此处，避免后续被"统一"掉。
2. **脱敏对 `PUBLIC` 载荷也执行。** `sanitize_*` 在 ALLOW 分支是幂等的（只补
   `sensitivity` 和两个 `false` 标志），但对所有载荷调用可以保证"新增端点忘了脱敏"
   这类漏网不会发生。
3. **`normalized_key` 跟着 `name` 一起脱敏。** 它是 `name` 的小写折叠形式，
   只抹 `name` 会通过 `normalized_key` 泄漏同一个字符串。
4. **节点详情用 `valid_only=False` 读关系。** 详情页的职责是暴露"这条事实已失效"，
   隐藏它会让用户误以为关系从未存在。失效标志由每条边的 `is_valid` 承担。

### 1.2 前端

| 交付物 | 说明 |
| --- | --- |
| `src/types/jkg.ts` | `JkgState` / `JkgStatus` / `JkgOverview` / `JkgNode` / `JkgEdge` / `JkgSource` / `JkgNodeDetail` / `JkgNeighbor` / `JkgPage<T>` |
| `src/services/jkg/jkgClient.ts` | 照 `jmrClient.ts` 结构；503 的 `error.code` 映射到 `disabled` / `schema_not_ready` |
| `src/stores/jkgStore.ts` | zustand；`refreshStatus()` 非 ready 时清空数据且不发数据请求；递增 request id 丢弃过期响应 |
| `src/features/jkg/JkgWorkspace.tsx` | 五态 + 概览 / 节点列表 / 节点详情 / 关系列表 |
| `app/jkg.tsx` | 路由页，`Screen` + `JkgWorkspace` |
| `app/(tabs)/settings.tsx` | 追加一行 `router.push('/jkg')`，未改既有行 |
| `tests/unit/jkgClient.test.ts` / `jkgStore.test.ts` / `jkgWorkspace.test.tsx` | 83 个用例 |

关键设计决定：

1. **`total === null` 显示 `—（扫描被截断）`。** `formatTotal()` 是导出的纯函数并有
   独立测试，锁死"null 绝不变成 0"。
2. **`phase` 是单向的状态机。** `refreshStatus()` 读到 `state !== 'ready'` 时，
   先把 `overview` 置 `null`、`nodes`/`edges` 置 `[]`，再设置 `phase`。
   不保留上一次的 ready 数据，避免"关掉开关后仍显示旧图"。
3. **`disabled` / `schema_not_ready` 不提供启用按钮。** 前端无法写服务端配置，
   提供按钮只会制造"点了没反应"的假象。文案明确指向运维操作。
4. **并发用 request id，不用 AbortController。** 这个 store 的响应都是小 JSON，
   丢弃比中止更简单，也避免在 RN 上依赖 `AbortController` 的可用性。

---

## 2. 文件清单（行数）

新增：

| 路径 | 行数 |
| --- | --- |
| `jme/app/jkg/governance.py` | 223 |
| `jme/app/schemas/jkg.py` | 358 |
| `jme/app/api/routes/jkg.py` | 341 |
| `jme/tests/test_jkg_api.py` | 1149 |
| `src/types/jkg.ts` | 191 |
| `src/services/jkg/jkgClient.ts` | 707 |
| `src/stores/jkgStore.ts` | 420 |
| `src/features/jkg/JkgWorkspace.tsx` | 822 |
| `app/jkg.tsx` | 15 |
| `tests/unit/jkgClient.test.ts` | 581 |
| `tests/unit/jkgStore.test.ts` | 518 |
| `tests/unit/jkgWorkspace.test.tsx` | 433 |
| `docs/03-功能模块/JKG/JKG-INT-03-API.md` | 428 |
| `docs/04-开发记录/JKG/JKG-INT-03-Report.md` | 319 |

修改：

| 路径 | 变更 |
| --- | --- |
| `jme/app/main.py` | +16 行（仅追加 `jkg_router` 注册块，`git diff --stat` 为 `16 ++++++++++++++++`，无删除） |
| `app/(tabs)/settings.tsx` | +5 行（追加一个 `Row`） |

`git status` 确认没有其他被触碰的既有文件。

---

## 3. 测试命令与真实尾行

### 3.1 后端全量

```
cd jme && ./.venv/bin/python -m pytest -p no:cacheprovider -q
```

尾行（原样）：

```
[P0-03A GATE(plugin)] forced=True safety=27/27 remediation=40/40 total=1745 filters=none collect_only=False ok=True
[P0-03A GATE] forced=True collected=27/27 critical=19/19 remediation=40/40 filters=none
.................                                                        [100%][P0-03A GATE RESULT] collected=67 executed=67 passed=67 failed=0 skipped=0 collect_only=False
[P0-03A GATE(plugin)] RESULT collected=1745 executed=1745 passed=1745 failed=0 skipped=0 collect_only=False
```

计数：**1745 collected / 1745 passed / 0 failed / 0 skipped**。

### 3.2 后端新文件 + 安全套件

任务书里给的安全套件路径是 `tests/test_startup_safety/`（目录），实际是单文件
`tests/test_startup_safety.py`。按实际名调整后：

```
cd jme && ./.venv/bin/python -m pytest -p no:cacheprovider \
  tests/test_jkg_api.py tests/test_startup_safety.py \
  tests/test_p0_remediation_gate.py tests/test_p0_remediation_r2.py \
  tests/test_p0_remediation_r3.py tests/test_p0_remediation_r4.py -q
```

尾行（原样）：

```
[P0-03A GATE(plugin)] forced=True safety=27/27 remediation=40/40 total=142 filters=none collect_only=False ok=True
[P0-03A GATE] forced=True collected=27/27 critical=19/19 remediation=40/40 filters=none
......................................................................   [100%][P0-03A GATE RESULT] collected=67 executed=67 passed=67 failed=0 skipped=0 collect_only=False
[P0-03A GATE(plugin)] RESULT collected=142 executed=142 passed=142 failed=0 skipped=0 collect_only=False
```

计数：**142 collected / 142 passed / 0 failed / 0 skipped**。

### 3.3 前端类型检查

```
npx tsc --noEmit
```

输出尾行（原样）：

```
TSC_EXIT=0
```

即 0 errors。

### 3.4 前端 JKG 测试

```
npx jest tests/unit/jkgClient.test.ts tests/unit/jkgStore.test.ts tests/unit/jkgWorkspace.test.tsx
```

尾行（原样）：

```
Test Suites: 3 passed, 3 total
Tests:       83 passed, 83 total
Snapshots:   0 total
Time:        2.021 s, estimated 3 s
Ran all test suites matching tests/unit/jkgClient.test.ts|tests/unit/jkgStore.test.ts|tests/unit/jkgWorkspace.test.tsx.
```

### 3.5 前端全量

```
npx jest
```

尾行（原样）：

```
Test Suites: 1 skipped, 88 passed, 88 of 89 total
Tests:       4 skipped, 807 passed, 811 total
Snapshots:   0 total
Time:        12.263 s, estimated 14 s
Ran all test suites.
```

**0 failed。** 跳过 4 个，与基线一致（本轮未新增 skip）。

> 如实记录一次抖动：首次全量运行时 `tests/unit/costCenterScreen.test.tsx` 有 1 个
> 用例失败（`waitForOverview` 相关）。单独运行该文件通过，全量重跑也通过。
> 该文件与本轮改动无关（JKG 没有触碰 `costStore` / `costCenter`）。判定为既有
> 异步时序抖动，不是本轮引入。报告不掩盖这次失败，也不把它算作"曾经通过"。

---

## 4. 测试总数汇总

| 套件 | collected | passed | failed | skipped |
| --- | --- | --- | --- | --- |
| 后端全量 | 1745 | 1745 | 0 | 0 |
| 后端（新文件 + 安全专项） | 142 | 142 | 0 | 0 |
| 前端 JKG 三文件 | 83 | 83 | 0 | 0 |
| 前端全量 | 811 | 807 | 0 | 4 |

后端新增用例 47 个（`tests/test_jkg_api.py`），前端新增 83 个。

---

## 5. 实际遇到并解决的问题

### 5.1 `main.py` 模块级导入 JKG 导致既有测试红

第一版把 `jkg_router` 加进了 `app/api/routes/__init__.py` 的导入列表，于是
`main.py` 的模块级 `from .api.routes import (...)` 间接依赖了 JKG。既有用例
`test_composition_root_imports_jkg_only_lazily` 断言 `main.py` 顶层导入区
不得出现 `jkg` 字面量。

修复：`routes/__init__.py` 不导出 `jkg_router`；`main.py` 在 `create_app()` 函数体内
`from .api.routes.jkg import router as jkg_router` 后再注册。这与 `container.py`
里 `JkgCompositionAdapter` 的延迟导入风格一致。

这条测试的价值正在于此：它把"JKG 不在启动路径上"从注释变成了可执行断言。

### 5.2 编辑 `main.py` 时破坏了 CRLF

项目里 `main.py` 是 CRLF 换行。第一次编辑把 `hybrid_router` 那一行改成了 LF，
`git diff` 显示该行被"修改"（实际只是行尾变化）。虽然不影响运行，但会让 diff
噪音掩盖真实改动。用字节级替换把 CRLF 恢复，`git diff --stat` 现在是纯 `+16`。

### 5.3 `PageMeta.total` 是 `int`，无法表达 `null`

见 1.1 第 1 点。没有改 `schemas/common.py`（不在本轮范围且被既有模块使用），
而是在 `schemas/jkg.py` 里定义 JKG 自己的分页信封。

### 5.4 RNTL v14 的 `render` 变成 async

`jkgWorkspace.test.tsx` 初版按同步 `render()` 写，结果 `getByText` 找不到任何节点，
报错还停留在上一步的 "`render` function has not been called"。读
`node_modules/@testing-library/react-native/dist/render.js` 才发现 v14 的 `render`
是 `async function`（内部 `await act(...)`）。

修复：`renderWorkspace()` 改为 `async`，所有用例改 `async () => {}` 并 `await`；
`fireEvent.press` / `fireEvent.changeText` 也一并 `await`。

### 5.5 `tsconfig` 的 `noUncheckedIndexedAccess`

项目开了 `noUncheckedIndexedAccess` + `noUnusedLocals`，测试里
`calls[0].url`、`const [item] = ....data` 全部报 `possibly 'undefined'`。

修复：`calls[0]!.url`；解构改为 `const item = (await client.listNodes(TOKEN)).data[0]!;`。
没有用 `as any` 绕过——这些是真实可能为空的位置，断言操作符表达了"测试里我已知它
存在"的意图，同时保留类型检查。

### 5.6 store 测试把服务端 JSON 形状灌进了 UI 类型

`jkgStore.test.ts` 里为了省事直接复用了描述服务端 snake_case JSON 的 `makeNode()` /
`OVERVIEW` 常量去 `setState`。`tsc` 报 `Type '{ counts: ... }' is missing ...
scannedEdges`。这不只是类型噪音：如果 store 被灌入 snake_case 对象，测试会在
错误的数据形状上"通过"。

修复：新增 `nodeFixture()` / `overviewFixture()` / `metaFixture()` 三个 camelCase
的 UI 侧 fixture，与 JSON fixture 明确分开，并在注释里写明为什么必须分开。

### 5.7 指定测试路径与实际不符

任务书写的 `tests/test_startup_safety/` 是目录，实际为单文件
`tests/test_startup_safety.py`；门禁插件按文件名子串 `test_startup_safety.py`
计数，下限 27。按目录路径跑会收集 0 个安全用例 → 门禁 `Exit`（退出码非 0）。
按实际文件名跑即 27/27。

同时确认：单文件 / 子集运行会被 P0-03A 门禁拒绝（`safety=0/27`），这是既有约束，
不是本轮引入的问题。

### 5.8 客户端测试里 3 个真实缺陷

- 节点详情响应是 `{ "data": {...} }`，初版按裸对象解析 → 字段全 `undefined`。
- `JkgClientError` 的 message 曾拼接服务端原文，可能回显 token → 改为固定文案，
  服务端 code 只放 `serverCode`。
- 邻居方向字段解析漏了 `direction` 的兜底。

三者都是测试先红后修，不是"测试写宽松让它绿"。

---

## 6. 未做的事（明确声明）

1. **未执行任何 git 写操作。** 没有 `add` / `commit` / `push` / `reset` / `clean` /
   `checkout` / `stash` / `worktree`。只用过 `git status` 和 `git diff` 查看。
2. **未做任何 DDL。** 没有 `CREATE TABLE`，没有改 Schema v6，没有动
   `jme/app/database/migrations*` 的 `MIGRATIONS` 版本号，没有重建数据库。
3. **未在启动路径装 JKG schema。** 表安装只发生在测试里显式调用
   `tests/_fixtures/jkg_schema_factory.create_jkg_schema`，以及生产用的独立安装器。
   路由和 `main.py` 都不触发表创建。
4. **未修改 INT-01 冻结文件。** `jme/app/jkg/` 下的 `schema.py` / `models.py` /
   `normalization.py` / `repository.py` / `service.py` / `query.py` /
   `serialization.py` / `errors.py` 一个字节都没改（`git status` 里没有它们）。
5. **未修改禁改目录。** `jme/app/services/**`、`repositories/**`、`core/**`、
   `database/**`、`governance/**`、`jmr/**` 均未触碰。
6. **未修改 `jme/tests/conftest.py`、`tests/test_startup_safety.py`、`P0_ALLOWLIST`。**
   零新增豁免。
7. **未改三个 iOS 文件。** `app/(tabs)/_layout.tsx`、`app/(tabs)/memory.tsx`、
   `src/components/memory/MemoryOverviewPanel*` 一个字符都没动。
8. **未做生产验证。** 所有测试跑在临时 SQLite 上。本报告不含任何生产环境结论。
9. **未做独立审计。** 本阶段状态为「主 Agent 待验收」。

---

## 7. 已知风险

| 风险 | 说明 | 缓解 |
| --- | --- | --- |
| 脱敏只覆盖出口 | 敏感原文仍在磁盘上（写入侧本项目范围内不做二次过滤） | 出口脱敏是纵深防御，不是写入过滤的替代；写入侧合规由既有 JMR 流程负责 |
| `overview` 的 `valid_edges` / `invalid_edges` 是有界扫描 | 边很多时只描述窗口内的情况 | 响应强制带 `truncated`，文档和 UI 都标注"仅统计最近扫描范围"，不当作全表结论 |
| `q` 搜索走子串匹配 | 大图上可能慢 | 由已冻结的 `JkgRepository` 决定，本轮不改；`page_size` 上限 100 限制单次开销 |
| 前端 `disabled` 无自助启用 | 产品上不提供开关 | 有意如此：前端不能写服务端配置，假开关比没有更糟 |
| 前端全量测试存在时序抖动 | `costCenterScreen.test.tsx` 偶发 1 例失败 | 与本轮改动无关（未触碰 `costStore`）；单独跑与重跑均通过，已如实记录 |
| 节点详情的关系数可能被截断 | `edges_truncated=true` 时 `edge_total` 可能为 `null` | 类型和 UI 都按 `number \| null` 处理，显示"未知"而非 0 |

---

## 8. 验收状态

**主 Agent 待验收。**
