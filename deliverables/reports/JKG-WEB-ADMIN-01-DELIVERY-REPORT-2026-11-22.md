# JKG-WEB-ADMIN-01 交付报告（8777 挂载 JKG Web 图谱与受控管理台）

- 任务编号：JKG-WEB-ADMIN-01
- 仓库：`D:\JarvisAI`，分支 `main`
- 回退点：本地 tag `pre-jkg-web-admin-01` → `56743fb`（任务书写 `9a21a25`，实际基线已前进两次提交）
- 本地提交：
  - `cdff06d` feat(jkg): add /jkg-admin web graph console and controlled node/edge management APIs（15 个文件）
  - `228bd83` feat(jkg): link real /jkg-admin web console URL in iOS JKG overview（2 个文件）
- **推送状态：未完成。** 两次 `git push` 与一次 `ls-remote` 均失败（`Connection was reset` / `Failed to connect to github.com:443`）。网络恢复后执行：
  ```powershell
  git -C D:\JarvisAI push origin main
  git -C D:\JarvisAI ls-remote origin refs/heads/main
  ```
  要求 `ls-remote` 返回 `228bd83…`，否则视为未完成。

---

## 1. 一键回退

```powershell
git -C D:\JarvisAI revert --no-commit 228bd83 cdff06d
git -C D:\JarvisAI commit -m "revert: roll back JKG-WEB-ADMIN-01"
```

两个提交有依赖：`228bd83`（iOS 链接）依赖 `cdff06d`（服务端 `/jkg-admin` 与 PATCH），只回退其一会产生死链或编译问题，建议成对回退。

---

## 2. 交付内容

### 服务端（`cdff06d`）

- `GET /jkg-admin`（含 `/`）、`/jkg-admin/app.js`、`/jkg-admin/styles.css`
  - 固定字符串路由，无路径参数；`resolve + is_relative_to` 纵深防御。
  - `Cache-Control: no-store`、`X-Content-Type-Options: nosniff`、CSP（`script-src 'self'; style-src 'self'` 等）、`Referrer-Policy: no-referrer`。
  - 页面壳公开但不含任何数据或 token；缺失文件返回纯文本 404。
- `PATCH /api/v1/jkg/nodes/{node_id}`
  - `display_name`：NFKC、去控制字符、折叠空白、≤ 200；只改 `name`，`canonical_name` / `normalized_key` 不变；写 `metadata.admin_edit`。
  - `status`：`ACTIVE ↔ INVALID`。隐藏时同一事务级联所有相连 ACTIVE 边并返回 `edges_invalidated`；恢复节点不恢复边；相同状态幂等。
  - 404 `jkg_node_not_found`、422、503 沿用既有语义。
- `PATCH /api/v1/jkg/edges/{edge_id}`：`ACTIVE ↔ INVALID`，404 `jkg_edge_not_found`，幂等。
- **持久隐藏**（用户确认的语义）：
  - 节点/边 metadata 写 `manual_invalidation`（`active/reason/at/restored_at/source`）。
  - 所有自动置 ACTIVE 的路径均已封死：`upsert_node`、`reactivate_node`、`_upsert_edge_once`、`add_edge_sources`、`sync_memory`、`lifecycle._mark_stale`；`reconcile_stale_nodes` 只处理 ACTIVE，不可达。
  - 历史非手工 INVALID 边在端点后被隐藏时，上述路径会补写 `CASCADE_NODE_INVALIDATED` 标记并保持 INVALID。
  - 隐藏节点后由 ingestor 新建的边生而 INVALID，来源照常写入。
  - 只有管理台显式恢复会清除标记。
- 零 DDL、零迁移、`jme/app/database/` 零改动；所有写操作只经 `JkgRepository` 写 `jkg_*` 派生表。

### Web 管理台（`jme/app/static/jkg_admin/`）

- 纯原生 HTML/CSS/ES6 + SVG，零外网 CDN、零构建依赖。
- Token 门禁：仅 `sessionStorage`（`jkg_admin_token`），`X-API-Token` 头，绝不进 URL；退出清空；401 重新拉起门禁。
- 顶部总览：就绪状态、ACTIVE / INVALID 节点、有效关系、来源总数；`meta.total=null` 显示「—」。
- 运维：「增量同步」`POST /sync/tick?limit=200`；「陈旧节点演练」先 `dry_run=true`，弹窗展示结果，二次确认后 `dry_run=false`。
- 图谱：按类型着色、滚轮缩放、拖拽、点击高亮一跳邻居与关联边。
- 列表：关键词、状态（默认 ACTIVE）、类型筛选、分页 20；节点/关系双子页。
- 详情：属性、关联边、来源记忆只读摘要（只显示 `memory_id`/状态/有效性，不含正文）；内联改名、节点隐藏/恢复、逐条边隐藏/恢复；写后刷新总览/列表/图谱/详情并 Toast。
- 所有数据文本经 `textContent` / 安全 DOM 构造，零 `innerHTML` / `eval`；CSP 兼容（无内联脚本/样式）。
- 浏览器点验中发现并修复：
  1. `renderDetail` 未解包 `{data:{node…}}`，详情面板全「—」；
  2. 隐藏后 `loadGraph()` 清空 `selectedId`，详情停留旧状态；
  3. 连续写操作并发 `afterWrite` + HTTP 缓存复用写前响应；改为显式传目标 id、`fetch(..., {cache:'no-store'})`；
  4. `toggleNode` 改为读取最近一次详情 payload，而非 DOM 徽标；
  5. 边操作按钮在 `finally` 中按 `isConnected` 复位；
  6. 补空 favicon，消除控制台 404。

### iOS 概览联动（`228bd83`）

- `JkgWorkspace` 恢复「电脑浏览器管理台」卡片：`buildJkgAdminUrl` 去尾部斜杠、空值回落 `http://127.0.0.1:8777`，一键复制 + 「已复制」反馈（2 秒复位）。
- 测试覆盖默认地址、带尾部斜杠、空值回落、复制反馈；既有概览/同步/建图断言保留。

---

## 3. 门禁（严格串行）

| 门禁 | 结果 |
| --- | --- |
| 后端全量 `pytest -q`（`FASTEMBED_CACHE_PATH=D:\JarvisAI\jme\data\models`） | **2513 passed / 0 failed / 0 skipped**；P0-03A **67/67**，`filters=none`，`collect_only=False` |
| 前端 `npx tsc --noEmit` | **exit 0** |
| 前端 `npx jest --runInBand` | **985 passed / 0 failed / 4 skipped**（仓库既有跳过），98 个套件通过、1 个跳过 |
| `node --check app.js` | exit 0 |
| `git diff --check` | exit 0 |
| 零越界 | `git diff --name-only pre-jkg-web-admin-01 -- jme/app/database` 为空 |

---

## 4. 真浏览器点验（18777 + `%TEMP%` 临时库）

环境：临时 v6 库预置 3 条记忆、3 个节点（PERSON/PROJECT/EVENT）、2 条边；`JME_PORT=18777`、`JME_API_TOKEN=smoke-token-123`；全程未触碰 `8777` 与 `jme.db`；验完停进程并删除临时目录。

通过项：

1. 错误 token → 「Token 无效或已过期」；正确 token → 进入。
2. 总览：ACTIVE 3 / INVALID 0 / 有效关系 2 / 来源 2。
3. 图谱渲染；点击节点加载详情与一跳关联边。
4. 列表搜索 `Jarvis` → 1 条；类型筛选 PROJECT → 1 条。
5. 改名 `梅凯龙` → `梅凯龙 UI`，规范名/归一键不变。
6. 隐藏节点 → 级联 2 条边，INVALID 计数 1；详情立即更新为「INVALID / 恢复节点」。
7. INVALID 筛选看到隐藏节点；恢复节点 → ACTIVE，关联边保持 INVALID。
8. 单条边隐藏/恢复，有效关系计数同步变化，详情即时更新。
9. 「增量同步」返回处理 0 条；「陈旧节点演练」展示 dry-run 结果，取消后无写入。
10. 退出登录 → `sessionStorage` 清空并回到门禁。
11. 控制台零报错（仅故意输错 token 的 3 次 401）。

---

## 5. 独立只读审查（Qwen4 Max）

结论：**P0 = 0，P1 = 0，P2 = 6**。审查实跑前端 31/31、后端 176/176（含门禁专项）。

已处理：

- P2-1 新 schema 类补入 `__all__`。
- P2-2 `container.py` / `adapter.py` 的写入口注释改为「worker + 受控管理动作」。
- P2-4 `toggleNode` 不再从 DOM 读状态。
- P2-5 边按钮在 `finally` 复位。
- P2-3 补了「改名 + 隐藏同一请求」组合用例。

未处理（建议后续）：

- 503（disabled / schema_not_ready）专项 PATCH 用例；>200 条边 hub 节点的级联分页用例；真实出厂静态壳的自动化「无数据」断言（本次已人工与浏览器核验）。
- 新文件行尾风格：静态三件为 LF，Python 两件为 CRLF；功能无影响。

---

## 6. 在电脑上使用的 3 步

1. 确认 JME 已启动（本机 `http://127.0.0.1:8777/health` 返回 200）。
2. 浏览器打开 `http://127.0.0.1:8777/jkg-admin`（手机热点/局域网用 `http://192.168.1.4:8777/jkg-admin`）。
3. 输入本机 JME Token（`jme\data\.jme_token` 文件内容），点击「进入管理台」。

Token 只存在当前标签页的 `sessionStorage`，关闭标签页即清除；页面本身不含任何数据，所有 `/api/v1/jkg/*` 请求都需要 Token。

---

## 7. 已知限制与风险

1. **推送未完成**：见文首命令；网络恢复后必须执行并用 `ls-remote` 核对。
2. **`/jkg-admin` 壳对可达网络公开**：这是任务书要求（页面不含数据或 token）。若后续希望隐藏页面存在性，可只在本机回环或 LAN 测试模式下挂载。
3. **陈旧节点演练的真实结果取决于记忆内容**：临时库中的合成记忆不会被当前规则重新产出，因此 dry-run 显示 3 个节点都会失效；这是数据状态，不是误报。生产环境执行前应先看 dry-run 清单。
4. **恢复边不检查端点状态**（契约明确）：管理员可显式恢复端点仍隐藏的边；下一次 ingest / sync 会因端点隐藏再次压回 INVALID。
5. **静态页未做移动端布局的真机点验**：桌面浏览器已验，响应式断点只做了代码审查。
6. **iOS 端不提供图谱明细**：仍按 UI-POLISH-02 的纯概览设计，明细统一在 Web 管理台。