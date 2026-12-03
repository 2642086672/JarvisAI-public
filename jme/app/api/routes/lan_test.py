"""Controlled LAN test page for real-device verification.

This route is only registered when ``JME_LAN_TEST=1`` is set explicitly. It
serves a single-page test client that talks to the real HTTP API.

Auth model
----------
The token lives in one in-memory JS object only. It is never written to the
URL, localStorage, sessionStorage, a cookie, or a log. Every API call goes
through ``apiFetch``, which reads the token from that single state object, so
a verified token is reused by every subsequent request. A 401/403 is never
swallowed: it raises an explicit auth error and flips the page into the
"re-enter token" state.
"""
from __future__ import annotations

from fastapi import APIRouter
from fastapi.responses import HTMLResponse

router = APIRouter(tags=["lan-test"])

PAGE = r"""<!DOCTYPE html>
<html lang="zh-CN">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<title>JME 真机测试</title>
<style>
  :root { color-scheme: dark; }
  body { font-family: -apple-system, system-ui, sans-serif; margin: 0; padding: 16px;
         background: #111; color: #eee; }
  h1 { font-size: 20px; margin: 0 0 12px; }
  h2 { font-size: 16px; margin: 20px 0 8px; }
  label { display: block; font-size: 13px; color: #aaa; margin-bottom: 4px; }
  input, textarea, button { font-size: 16px; padding: 10px; width: 100%;
         border-radius: 10px; border: 1px solid #333; background: #1c1c1e;
         color: #eee; box-sizing: border-box; }
  textarea { min-height: 110px; }
  button { background: #0a84ff; border: none; margin-top: 8px; font-weight: 600; }
  button.secondary { background: #333; }
  button.danger { background: #c0392b; }
  button:disabled { background: #2a2a2a; color: #777; }
  pre { background: #1c1c1e; padding: 12px; border-radius: 10px; font-size: 12px;
        white-space: pre-wrap; word-break: break-all; max-height: 300px;
        overflow-y: auto; }
  .row { margin-top: 12px; }
  .card { background: #1c1c1e; border-radius: 10px; padding: 10px; margin-top: 8px; }
  .muted { color: #888; font-size: 12px; }
  .ok { color: #32d74b; font-size: 13px; font-weight: 600; }
  .bad { color: #ff453a; font-size: 13px; font-weight: 600; }
  .banner { background: #3a1d1d; border: 1px solid #ff453a; border-radius: 10px;
            padding: 10px; margin-top: 10px; font-size: 13px; }
</style>
</head>
<body>
<h1>JME 真机测试</h1>
<p class="muted">真实服务 · 真实 SQLite · 真实 HTTP 请求。Token 仅保存在页面内存中。</p>

<label for="token">API Token</label>
<input id="token" type="password" autocomplete="off" autocorrect="off"
       autocapitalize="off" spellcheck="false"
       placeholder="输入 data/.jme_token 的内容">
<div class="row">
  <button onclick="verifyToken()">验证 Token</button>
  <button class="secondary" onclick="clearToken()">清除 Token</button>
</div>
<p id="authState" class="muted">状态：未输入 Token</p>
<div id="authBanner"></div>

<div class="row">
  <button class="secondary" onclick="checkHealth()">1. 连接健康检查</button>
</div>

<h2>3. 提交中文对话并提取</h2>
<textarea id="conversation">我从事物流快运行业，负责省区客服质管和理赔工作。
JarvisAI 项目计划明年支持 NAS 部署。
我养了两只猫，喜欢去舟山海边拍视频。</textarea>
<div class="row">
  <input id="conversation_id" value="iphone-test-1" placeholder="conversation_id">
</div>
<div class="row"><button onclick="extract()">执行记忆提取</button></div>

<h2>4. 候选列表</h2>
<div class="row"><button class="secondary" onclick="loadCandidates()">刷新候选</button></div>
<div id="candidates"></div>

<h2>5. 搜索已保存的记忆</h2>
<div class="row"><input id="query" value="舟山" placeholder="关键词或语义查询"></div>
<div class="row">
  <button onclick="hybridSearch()">混合检索 (JME-4)</button>
  <button class="secondary" onclick="search()">FTS5 关键词搜索</button>
</div>

<h2>6. 向量索引与一致性管理 (JME-4)</h2>
<div class="row">
  <button class="secondary" onclick="indexStatus()">索引状态</button>
  <button class="secondary" onclick="checkConsistency()">一致性检查</button>
  <button class="secondary" onclick="rebuildIndex()">重建向量索引</button>
</div>

<h2>结果</h2>
<pre id="output">等待操作…</pre>

<script>
// ---------- single source of truth for the token ----------
const TokenState = { value: '', verified: false };

function setToken(raw) {
  TokenState.value = String(raw || '').trim();
  TokenState.verified = false;
  renderAuth();
}

function clearToken() {
  setToken('');
  document.getElementById('token').value = '';
  document.getElementById('output').textContent = 'Token 已清除，请重新输入。';
}

function renderAuth() {
  const state = document.getElementById('authState');
  const banner = document.getElementById('authBanner');
  banner.innerHTML = '';
  if (!TokenState.value) {
    state.textContent = '状态：未输入 Token';
    state.className = 'muted';
  } else if (TokenState.verified) {
    state.textContent = '状态：Token 已验证，后续请求将自动携带';
    state.className = 'ok';
  } else {
    state.textContent = '状态：已输入，尚未验证（点击「验证 Token」）';
    state.className = 'muted';
  }
}

// ---------- unified API client ----------
async function apiFetch(path, options) {
  const opts = options || {};
  const token = TokenState.value;
  if (!token) {
    renderAuth();
    throw authError('尚未输入 API Token，请先填写并验证。');
  }
  opts.headers = Object.assign({ 'X-API-Token': token }, opts.headers || {});
  const response = await fetch(path, opts);
  let body = null;
  try { body = await response.json(); } catch (error) { body = null; }
  if (response.status === 401 || response.status === 403) {
    TokenState.verified = false;
    renderAuth();
    showBanner('身份验证失败（HTTP ' + response.status + '）。Token 可能已失效或输入错误，请重新输入。');
    throw authError('HTTP ' + response.status + ' 身份验证失败');
  }
  if (!response.ok) {
    const detail = body && body.error ? body.error.message : '';
    throw new Error('HTTP ' + response.status + (detail ? '：' + detail : ''));
  }
  return { status: response.status, body: body };
}

function authError(message) {
  const error = new Error(message);
  error.auth = true;
  return error;
}

function showBanner(message) {
  document.getElementById('authBanner').innerHTML =
    '<div class="banner">' + message.replace(/</g, '&lt;') + '</div>';
}

function showError(error) {
  if (error && error.auth) {
    out('身份验证失败', error.message);
  } else {
    out('请求失败', error && error.message ? error.message : String(error));
  }
}

function out(label, data) {
  document.getElementById('output').textContent = label + '\n' +
    (typeof data === 'string' ? data : JSON.stringify(data, null, 2));
}

// ---------- actions ----------
async function verifyToken() {
  setToken(document.getElementById('token').value);
  if (!TokenState.value) {
    out('身份验证失败', '请先输入 API Token。');
    return;
  }
  try {
    const result = await apiFetch('/api/v1/memories?page_size=1');
    TokenState.verified = true;
    renderAuth();
    const unauthorised = await fetch('/api/v1/memories');
    out('Token 验证通过', '带 Token: ' + result.status +
        ' / 不带 Token: ' + unauthorised.status + '（后者应为 401）');
  } catch (error) {
    showError(error);
  }
}

async function checkHealth() {
  try {
    const response = await fetch('/health');
    out('GET /health -> ' + response.status, await response.text());
  } catch (error) { showError(error); }
}

async function extract() {
  try {
    const body = {
      conversation: document.getElementById('conversation').value,
      conversation_id: document.getElementById('conversation_id').value || 'iphone-test',
    };
    const result = await apiFetch('/api/v1/memories/extract', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
    out('POST /api/v1/memories/extract -> ' + result.status,
        JSON.stringify(result.body.counts));
    loadCandidates();
  } catch (error) { showError(error); }
}

async function loadCandidates() {
  try {
    const result = await apiFetch('/api/v1/memories/candidates?page_size=20');
    const data = result.body || {};
    const box = document.getElementById('candidates');
    box.innerHTML = '';
    (data.data || []).forEach(function (item) {
      const card = document.createElement('div');
      card.className = 'card';
      card.textContent = item.status + ' · ' + item.memory_type + ' · ' +
        String(item.content).slice(0, 60);
      const approve = document.createElement('button');
      approve.textContent = '确认保存';
      approve.onclick = function () { review(item.id, 'approve'); };
      const reject = document.createElement('button');
      reject.textContent = '拒绝';
      reject.className = 'danger';
      reject.onclick = function () { review(item.id, 'reject'); };
      card.appendChild(approve);
      card.appendChild(reject);
      box.appendChild(card);
    });
    out('候选数量: ' + (data.meta ? data.meta.total : 0), '');
  } catch (error) { showError(error); }
}

async function review(id, decision) {
  try {
    const result = await apiFetch(
      '/api/v1/memories/candidates/' + id + '/' + decision,
      { method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ actor: 'iphone' }) });
    out('POST /candidates/' + id + '/' + decision + ' -> ' + result.status,
        JSON.stringify(result.body));
    loadCandidates();
  } catch (error) { showError(error); }
}

async function search() {
  try {
    const query = encodeURIComponent(document.getElementById('query').value);
    const result = await apiFetch('/api/v1/memories/search?q=' + query);
    out('GET /api/v1/memories/search?q=' + query + ' -> ' + result.status,
        JSON.stringify(result.body));
  } catch (error) { showError(error); }
}

async function hybridSearch() {
  try {
    const query = encodeURIComponent(document.getElementById('query').value);
    const result = await apiFetch('/api/v1/memories/hybrid-search?q=' + query);
    out('GET /api/v1/memories/hybrid-search?q=' + query + ' -> ' + result.status,
        JSON.stringify(result.body));
  } catch (error) { showError(error); }
}

async function indexStatus() {
  try {
    const result = await apiFetch('/api/v1/memories/index/status');
    out('GET /api/v1/memories/index/status -> ' + result.status,
        JSON.stringify(result.body));
  } catch (error) { showError(error); }
}

async function checkConsistency() {
  try {
    const result = await apiFetch('/api/v1/memories/index/consistency');
    out('GET /api/v1/memories/index/consistency -> ' + result.status,
        JSON.stringify(result.body));
  } catch (error) { showError(error); }
}

async function rebuildIndex() {
  try {
    const result = await apiFetch('/api/v1/memories/index/rebuild', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ force: true })
    });
    out('POST /api/v1/memories/index/rebuild -> ' + result.status,
        JSON.stringify(result.body));
  } catch (error) { showError(error); }
}

renderAuth();
</script>
</body>
</html>
"""


@router.get("/api-test", response_class=HTMLResponse, include_in_schema=False)
def api_test_page():
    return HTMLResponse(PAGE)


@router.get("/api-test/info", include_in_schema=False)
def api_test_info():
    """Machine-readable endpoint the test page uses to confirm it is live."""
    return {"page": "jme-lan-test", "auth": "token-required-for-api-v1"}
