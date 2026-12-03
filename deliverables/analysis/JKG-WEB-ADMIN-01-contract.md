# JKG-WEB-ADMIN-01 接口契约（Phase 0 冻结）

- 仓库：`D:\JarvisAI`，分支 `main`
- 基线：`56743fb`（任务书写的是 `9a21a25`，之后已有两次提交；回退点打在当前 HEAD）
- 回退点：`pre-jkg-web-admin-01`（本地 tag）
- 权威边界：只写派生表 `jkg_nodes` / `jkg_edges` / `jkg_edge_sources`（仅在既有语义需要时）；**绝不写** `memory_records` / `memory_audit_logs`；**零 DDL**、零迁移。
- 用户已确认的语义：**手工隐藏是持久的**，来源记忆重新同步或重建图都不会自动复活；必须在管理台点「恢复」才回来。

---

## 1. 持久隐藏的存储约定（无 DDL）

节点 `metadata_json` 与边 `metadata_json` 中各存一个对象：

```json
{
  "manual_invalidation": {
    "active": true,
    "reason": "ADMIN_MANUAL",
    "at": "2026-11-22T10:00:00Z",
    "restored_at": null,
    "source": "jkg-admin"
  }
}
```

- `active === true` 表示手工隐藏生效；`reason` 取值：
  - `ADMIN_MANUAL`：用户在管理台直接隐藏；
  - `CASCADE_NODE_INVALIDATED`：因端点节点被隐藏而级联失效的边。
- 恢复时写 `active: false` 与 `restored_at`（保留审计痕迹，不删除键）。
- 判断一律用 `active is True`，缺失、损坏或非对象都视为「没有手工隐藏」。
- 不得把该键当作可编辑业务字段暴露给任意写入；只由下述管理接口维护。

### 同步/重建图的守卫（必须实现）

1. `JkgService.upsert_node`：已有节点 `status != ACTIVE` 时，若该节点 `manual_invalidation.active is True`，**不得**改回 `ACTIVE`（也不改写 `updated_at` / metadata），直接返回现状；否则保持原有复活行为。
2. `JkgService.reactivate_node`：若节点手工隐藏，返回 `False`，不改任何行；否则原行为不变。
3. `JkgService._upsert_edge_once`：已有边 `status != ACTIVE` 时，若该边手工隐藏，**不得**改回 `ACTIVE`；新增来源照常写入（`sources_added` 正常返回）。
4. `reconcile_stale_nodes` 只扫 `ACTIVE` 节点，无需改动。
5. 管理台的「恢复」走独立方法（见 §2），先清标记再置 `ACTIVE`，不复用 `reactivate_node`。

---

## 2. 受控管理接口（挂在 `jkg.py`，沿用 `/api/v1/jkg` 前缀与 `X-API-Token` 依赖）

### 2.1 `PATCH /api/v1/jkg/nodes/{node_id}`

请求体（两个字段至少一个，均缺省或 `null` 视为未提供）：

```json
{ "display_name": "张三", "status": "ACTIVE" }
```

- `display_name`：`string`，经 `canonicalize_entity_name` 规范化（NFKC、去控制字符、折叠空白），非空且 ≤ 200 字符；**只更新 `name`**，`canonical_name` 与 `normalized_key` 保持不变（保证去重键稳定）。同时写 `metadata.admin_edit = {at, previous_name, new_name, source: "jkg-admin"}`。
- `status`：仅接受 `"ACTIVE"` / `"INVALID"`，其余 422。
  - `ACTIVE → INVALID`：软失效该节点；同一事务内把与该节点相连、且当前为 `ACTIVE` 的**所有**边置 `INVALID`，并给这些边写入 `manual_invalidation`（`reason=CASCADE_NODE_INVALIDATED`，`active=true`）。节点写 `reason=ADMIN_MANUAL`。返回 `edges_invalidated` 计数。
  - `INVALID → ACTIVE`：清节点手工隐藏标记（`active=false`、`restored_at`），置 `ACTIVE`；**不自动恢复任何边**。
  - 状态相同：幂等 200，不写行，`edges_invalidated=0`。
- 节点不存在：404，`code=jkg_node_not_found`。
- 表未安装 / 开关关闭：沿用 `jkg_schema_not_ready`（503）/ `jkg_disabled`（503）。
- 响应：

```json
{ "data": { ...JkgNodeItem, "edges_invalidated": 2 } }
```

### 2.2 `PATCH /api/v1/jkg/edges/{edge_id}`

请求体：

```json
{ "status": "INVALID" }
```

- `INVALID`：写边 `manual_invalidation`（`reason=ADMIN_MANUAL`、`active=true`），`status=INVALID`。
- `ACTIVE`：清手工标记，`status=ACTIVE`（不检查端点节点状态）。
- 相同状态：幂等 200。
- 不存在：404，`code=jkg_edge_not_found`；非法值 422。
- 响应：`{ "data": { ...JkgEdgeItem } }`。

### 2.3 错误码汇总

| 情形 | HTTP | code |
| --- | --- | --- |
| 缺 / 错 token | 401 | 既有 token 依赖 |
| 节点不存在 | 404 | `jkg_node_not_found` |
| 边不存在 | 404 | `jkg_edge_not_found` |
| 非法 status / 空名称 / 超长 | 422 | 既有 `ValidationError` 信封 |
| JKG 开关关闭 | 503 | `jkg_disabled` |
| 表未安装 | 503 | `jkg_schema_not_ready` |

新增错误类：`JkgNodeNotFoundError`、`JkgEdgeNotFoundError`（继承 `JmeError`，`status_code=404`），放在 `jme/app/jkg/errors.py` 并加入 `__all__`。

---

## 3. 静态管理台路由（`jme/app/api/routes/jkg_admin.py`，新）

显式三条路由，**不使用路径参数**（从根上消除目录穿越）：

- `GET /jkg-admin` 与 `GET /jkg-admin/` → `jme/app/static/jkg_admin/index.html`，`text/html; charset=utf-8`
- `GET /jkg-admin/app.js` → `text/javascript; charset=utf-8`
- `GET /jkg-admin/styles.css` → `text/css; charset=utf-8`

统一响应头：

```
Cache-Control: no-store
X-Content-Type-Options: nosniff
Content-Security-Policy: default-src 'self'; script-src 'self'; style-src 'self'; connect-src 'self'; img-src 'self' data:; base-uri 'none'; form-action 'none'; frame-ancestors 'none'
Referrer-Policy: no-referrer
```

- 文件缺失：404 纯文本，不返回目录列表。
- 静态根目录用模块级常量（如 `STATIC_DIR`），测试可 monkeypatch 到临时目录。
- **鉴权**：页面壳公开（不含任何数据或 token），所有 `/api/v1/jkg/*` 100% 走既有 token 依赖。
- 在 `main.py` 应用工厂内、JKG 路由之后挂载（工厂内导入，模块顶层不引入 JKG）。不放在 `lan_test` 开关里，本机与 LAN 都可用。

---

## 4. Web 管理台前端（`jme/app/static/jkg_admin/`）

- 纯原生 HTML + CSS + ES6，原生 SVG；零外网 CDN、零构建依赖；**无内联 `<script>` / `<style>` / `style=`
属性**（满足上述 CSP）。
- Token：首次进入模态框输入，仅 `sessionStorage`（键 `jkg_admin_token`），支持退出清空；401 时清空并提示。绝不放 URL、绝不 localStorage。
- 顶部：就绪状态、ACTIVE 节点 / INVALID 节点 / 有效关系 / 来源总数；按钮「增量同步」（`POST /sync/tick?limit=200`）与「陈旧节点演练」（`POST /sync/reconcile-stale-nodes?dry_run=true`），演练结果弹窗，可由用户二次确认后以 `dry_run=false` 执行。
- 左区：图谱（SVG，按实体类型着色、滚轮缩放、拖拽、点击高亮一跳邻居）与列表（搜索、状态筛选默认 ACTIVE、类型筛选、分页 20）双视图。
- 右区：节点属性、关联边列表（每条可隐藏 / 恢复）、来源记忆只读摘要（只显示 `memory_id` / 状态 / 有效性，不显示正文）；内联改名并保存；节点隐藏 / 恢复。
- 所有数据文本用 `textContent` 或安全 DOM 构造；**零未转义 `innerHTML`**。
- 操作成功后刷新总览、列表、图谱与详情，并显示轻量 Toast。

---

## 5. iOS 概览联动（`src/features/jkg/JkgWorkspace.tsx` + 测试）

- 「明细不在手机端」卡片替换为真实的「电脑浏览器管理台」卡片：
  - URL = `<JME Base URL 去尾部斜杠>/jkg-admin`；Base URL 为空时回落 `http://127.0.0.1:8777`。
  - 一键复制 + 「已复制」反馈（复用 `@/utils/clipboard`）。
  - 提示：在电脑浏览器打开并输入本机 JME Token，修改结果实时同步到手机端。
- 测试：默认地址、去尾部斜杠、复制成功反馈、无管理台假入口的旧断言移除。

---

## 6. 红线与验收

- 零 DDL、零迁移；`jme/app/database/` 零改动。
- `memory_records` / `memory_audit_logs` 在管理写操作前后行数与内容零变化（单测断言）。
- `GET /jkg-admin` 页面壳不含任何真实记忆内容或 token。
- 后端只跑新增文件的局部 pytest；前端只跑 `tests/unit/jkgWorkspace.test.tsx`。全量门禁由主 Agent 串行执行。
- 真浏览器点验：独立临时端口 + `%TEMP%` 临时库，不碰 `8777` 与 `jme.db`。