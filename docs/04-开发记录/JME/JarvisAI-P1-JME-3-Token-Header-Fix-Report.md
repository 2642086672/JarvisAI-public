# JarvisAI P1 · JME-3 真机测试页 Token 请求头问题 — 排查与修复报告

| 项目 | 内容 |
| --- | --- |
| 阶段 | JME-3 修复轮次 |
| 修复对象 | `/api-test` 真机测试页的请求鉴权 |
| 交付时间 | 2026-11-10 |
| 自动化测试 | 166 passed（新增 14 项） |
| 真实 HTTP 验证 | PASS（真实页面客户端代码 + 真实服务） |
| Git 提交 | 未提交（按要求不提交 Git） |

---

## 1. 修改文件

| 文件 | 修改内容 |
| --- | --- |
| `app/api/routes/lan_test.py` | 重写测试页：单一 Token 状态对象、统一 `apiFetch` 封装、401 明确提示、禁止静默空列表 |
| `tests/test_lan_test_page.py` | 新增 8 项页面与鉴权客户端测试 |
| `tests/test_extraction_api.py` | 新增 6 项 HTTP 鉴权测试（搜索/候选/审批的 200 与 401） |

未修改 JME-1、JME-2 功能，未改数据库 Schema，未改提取算法，未删除任何记忆或候选。

备份：`D:\JarvisAI\jme-backups\JME-3-pre-token-fix-20261110-200325\`

---

## 2. 根因

### 2.1 直接原因：Token 状态分散且无统一请求封装

旧页面为每个请求分别拼接头：

```js
const token = () => document.getElementById('token').value.trim();
const headers = () => ({ 'Content-Type': 'application/json', 'X-API-Token': token() });
```

每个请求各自从 DOM 读取输入框。这种写法有三个隐患：

1. **没有统一入口**：新增请求很容易漏掉 `headers()`，或改用 `Authorization`、或把
   token 拼进 URL。
2. **没有「已验证」状态**：页面无法区分「已输入」与「已验证」。验证通过后，
   只要输入框内容被改变、清空或页面重新渲染，后续请求就会带着空 Token 或旧
   Token 发出，而页面不会提示。
3. **Token 状态与输入框强耦合**：`type="password"` 输入框在 iOS Safari 上
   可能因自动填充、键盘建议或页面重新加载而改变内容，读取时机不同结果不同。

### 2.2 放大问题：401 被静默转换成「候选数量 0」

旧 `loadCandidates()`：

```js
const response = await fetch('/api/v1/memories/candidates?page_size=20', { headers: headers() });
const data = await response.json();
...
out('候选数量: ' + (data.meta ? data.meta.total : 0), '');
```

当响应是 401 时，响应体是 `{"error":{...}}`，没有 `meta`，于是页面显示
**「候选数量: 0」**，看起来像「提取成功但没有候选」，而不是一次鉴权失败。
这正是「执行记忆提取后候选数量为 0」的来源。

### 2.3 现象与根因的对应

| 现象 | 根因 |
| --- | --- |
| Token 验证返回 200，随后搜索 401 | 验证后 Token 状态未被锁定；后续请求在状态丢失后发出空 Token |
| 提取后候选数量为 0 | 401 被 `data.meta ? ... : 0` 静默转成 0 |
| 搜索返回 401 JSON | 后端鉴权本身正确，前端未携带 Token |

后端 Token 校验、CORS、路由顺序均无问题，**不需要也不允许为此关闭后端校验**。

---

## 3. 修复方案

### 3.1 单一 Token 状态对象（仅内存）

```js
const TokenState = { value: '', verified: false };
```

- Token 只写进这个对象，**不写入 URL、localStorage、sessionStorage、Cookie**。
- 页面重新加载后对象回到 `{ value: '', verified: false }`，必须重新输入（测试
  `test_page_reload_requires_token_again` 断言 `value: ''` 且不存在
  `localStorage`）。
- 输入框只作为「输入来源」，不再作为每次请求的读取来源。

### 3.2 统一 `apiFetch` 封装

所有需要鉴权的请求只能经过它：

```js
async function apiFetch(path, options) {
  const token = TokenState.value;
  if (!token) throw authError('尚未输入 API Token，请先填写并验证。');
  opts.headers = Object.assign({ 'X-API-Token': token }, opts.headers || {});
  const response = await fetch(path, opts);
  if (response.status === 401 || response.status === 403) {
    TokenState.verified = false;      // 立即失效
    renderAuth();
    showBanner('身份验证失败（HTTP ' + response.status + '）…');
    throw authError(...);             // 明确抛出，不吞掉
  }
  if (!response.ok) throw new Error('HTTP ' + response.status + ...);
  return { status: response.status, body: body };
}
```

要点：

- Token 从 `TokenState` 读取，所有请求共用同一份。
- 401/403 立即把状态置为未验证、顶部红色横幅提示、并抛出错误。
- 其余非 2xx 也抛出带状态码的错误。
- `verifyToken()` 成功后写入 `TokenState.verified = true`，后续请求沿用同一
  Token，直到 401 或用户点「清除 Token」。

### 3.3 页面状态可见

新增「状态：未输入 / 已输入未验证 / 已验证」文本与红色身份验证失败横幅，
用户能直接看出当前 Token 是否有效。

### 3.4 候选列表不再伪装成功

`loadCandidates()` 现在先经过 `apiFetch`；401 会抛错并显示「身份验证失败」，
而不是显示 0。只有真正的 200 响应才会渲染候选与数量。

---

## 4. 测试结果

### 4.1 自动化测试

```
166 passed, 1 warning in 14.86s
```

新增测试（14 项）：

| 文件 | 测试 |
| --- | --- |
| `test_lan_test_page.py` | 页面仅在 LAN 模式注册；统一客户端；仅内存保存；不含真实 Token；401 明确提示；重载需重新输入；LAN 模式下 API 仍强制鉴权 |
| `test_extraction_api.py` | 有效 Token 搜索 200；无 Token 搜索 401；错误 Token 搜索 401；候选 401；审批 401；提取 401 且响应不回显 Token |

测试使用 Mock Token（`page-test-token-do-not-leak-0123456789`），未输出真实
Token。

### 4.2 真实 HTTP 验证（真实页面客户端代码 + 真实服务）

把 `/api-test` 页面里**实际下发的 `<script>`** 抽取出来，在 Node 中配上 DOM
桩与真实 `fetch`，指向运行中的 JME 服务（`127.0.0.1:8777`，真实 SQLite），
依次执行「验证 Token → 搜索 → 提取 → 刷新候选」，并记录每个请求的真实
URL 与请求头。

```
PASS  验证 Token 后 TokenState.verified = true
PASS  TokenState 保存的是输入的 Token
PASS  所有鉴权请求都携带同一个已验证 Token  (authenticated=5)
PASS  无 Token 的请求仅为对比探测  (anonymous=1)
PASS  请求头名称正确 (x-api-token)
PASS  没有任何请求把 Token 放进 URL
PASS  无 Token 请求返回 401  (status=401)
PASS  错误 Token 请求返回 401  (status=401)
PASS  正确 Token 搜索返回 200  (status=200)

authenticated calls inspected: 6
ALL CHECKS PASSED
```

服务侧独立复核（curl，非前端模拟）：

| 检查 | 结果 |
| --- | --- |
| 页面下发内容含统一客户端 | 出现 6 次 `apiFetch` |
| 页面内容不含真实 Token | 0 处命中 |
| 无 Token 搜索 | `401` |
| 错误 Token 搜索 | `401` |
| 正确 Token 搜索 | `200` |
| 正确 Token 候选列表 | `200` |
| 正确 Token 提取 | `201` |
| LAN 模式防火墙规则 | 创建成功，关闭后 `REMOVED` |
| 端口 | 已释放，恢复 loopback |

### 4.3 回归

JME-1、JME-2 测试全部保留并通过；本轮未改数据库 Schema、未改提取算法、
未删除任何记忆或候选。

---

## 5. 真机复测步骤

请在 iPhone 14 Pro 上按以下步骤复测，并把每项实际结果反馈。

### 5.1 启动受控 LAN 模式

在 Windows 上以**管理员身份**打开 PowerShell：

```powershell
cd D:\JarvisAI\jme
$env:JME_LAN_TEST = "1"
powershell -ExecutionPolicy Bypass -File .\scripts\start_lan_test.ps1
```

记下打印的 `http://<IP>:8777/api-test` 地址。

### 5.2 iPhone 上操作

1. 确认 iPhone 与电脑在同一私有局域网。
2. Safari 打开该地址。
3. 在 Token 输入框填入 `D:\JarvisAI\jme\data\.jme_token` 的内容。
4. 点击 **「验证 Token」** — 应显示「Token 验证通过」，状态行变为
   「状态：Token 已验证，后续请求将自动携带」。
5. 点击 **「执行记忆提取」** — 应显示 `POST ... -> 201`，候选区出现候选卡片。
   **若显示「身份验证失败」红色横幅，说明 Token 未生效，请重新输入。**
6. 点击 **「刷新候选」** — 候选数量应与上一步一致（非 0）。
7. 对一条候选点 **「确认保存」**，另一条点 **「拒绝」** — 应显示 `200`。
8. 点击 **「搜索」**（关键词「舟山」）— 应显示 `200` 与记忆内容。
9. **刷新页面**（下拉刷新）— Token 状态回到「未输入 Token」，需要重新输入；
   这是预期行为，用于确认 Token 未持久化。
10. 故意输入错误 Token 并验证 — 应显示红色「身份验证失败」横幅。

### 5.3 结束后恢复

```powershell
powershell -ExecutionPolicy Bypass -File .\scripts\stop_lan_test.ps1
```

确认脚本输出 `Firewall rule 'JME-LAN-TEST-8777' removed.`，服务回到
loopback-only。

### 5.4 需要反馈的项

| # | 检查项 | 预期 | 实际 |
| --- | --- | --- | --- |
| 1 | 验证 Token 后状态显示已验证 | 是 | |
| 2 | 提取返回 201 | 是 | |
| 3 | 候选数量非 0 | 是 | |
| 4 | 审批 / 拒绝返回 200 | 是 | |
| 5 | 搜索返回 200 且有内容 | 是 | |
| 6 | 刷新页面后要求重新输入 Token | 是 | |
| 7 | 错误 Token 显示明确失败提示 | 是 | |
| 8 | 不再出现 401 静默变 0 | 是 | |
| 9 | 关闭后防火墙规则移除 | 是 | |

在收到上述实际结果之前，真机复测项标记为 **PENDING_USER**。

---

## 6. 安全确认

| 检查项 | 结果 |
| --- | --- |
| Token 仅在页面内存 | PASS |
| 不使用 localStorage / sessionStorage / Cookie | PASS |
| URL 中不含 Token | PASS |
| 页面下发内容不含真实 Token | PASS |
| 后端 Token 校验未关闭 | PASS（无 Token 401 / 错误 Token 401） |
| 本报告不含真实 Token | PASS |
| 防火墙仅 Private 网络 + TCP 8777 | PASS |

---

## 7. Git 状态

```
?? jme/
?? jme-backups/
?? deliverables/reports/JarvisAI-P1-JME-3-Token-Header-Fix-Report.md
```

未执行任何 Git 提交、reset、clean 或强制 checkout。 