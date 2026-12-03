/**
 * JKG Web 管理台（纯 ES6，零构建、零外链）。
 *
 * 约定：
 * - CSP: script-src 'self'; style-src 'self' —— 无内联 <script>/<style>/style=；
 * - 所有数据文本只经 textContent / createElement 安全构造，零 innerHTML；
 * - Token 只存 sessionStorage（键 jkg_admin_token），绝不进 URL / localStorage；
 * - 接口前缀 /api/v1/jkg，字段名与冻结契约一致。
 */
'use strict';

var API_BASE = '/api/v1/jkg';
var TOKEN_KEY = 'jkg_admin_token';
var PAGE_SIZE = 20;
var GRAPH_PAGE_SIZE = 100; // 服务端 MAX_PAGE_SIZE
var MAX_QUERY_LENGTH = 200;

/** @type {string} */
var token = readToken();
/** 视图状态 */
var view = { x: 0, y: 0, k: 1, inited: false };
var selectedId = null;
var detailNode = null; // 最近一次 GET /nodes/{id} 的 node 对象，写操作用它判断状态
var graphNodes = []; // {id, entity_type, display_name, status, x, y}
var graphEdges = []; // {id, subject_id, object_id, status}
var graphNodeById = new Map();
var listState = { page: 1, q: '', status: 'ACTIVE', entity_type: '', kind: 'nodes' };
var busy = { sync: false, stale: false, rename: false, toggleNode: false };
var toastTimer = 0;
var confirmAction = null;

/* ------------------------------------------------------------ 工具函数 */

function $(id) {
  return document.getElementById(id);
}

function el(tag, className, text) {
  var node = document.createElement(tag);
  if (className) {
    node.className = className;
  }
  if (text !== undefined && text !== null) {
    node.textContent = String(text);
  }
  return node;
}

function svgEl(tag) {
  return document.createElementNS('http://www.w3.org/2000/svg', tag);
}

function readToken() {
  try {
    return sessionStorage.getItem(TOKEN_KEY) || '';
  } catch (err) {
    return '';
  }
}

function writeToken(value) {
  try {
    if (value) {
      sessionStorage.setItem(TOKEN_KEY, value);
    } else {
      sessionStorage.removeItem(TOKEN_KEY);
    }
  } catch (err) {
    /* sessionStorage 不可用时静默：界面会停留在登录门禁。 */
  }
}

function clearText(node) {
  while (node.firstChild) {
    node.removeChild(node.firstChild);
  }
}

function qs(params) {
  var parts = [];
  Object.keys(params).forEach(function (key) {
    var value = params[key];
    if (value === undefined || value === null || value === '') {
      return;
    }
    parts.push(encodeURIComponent(key) + '=' + encodeURIComponent(String(value)));
  });
  return parts.length > 0 ? '?' + parts.join('&') : '';
}

function formatTime(value) {
  if (!value) {
    return '—';
  }
  return String(value).replace('T', ' ').slice(0, 19);
}

function formatTotal(total) {
  return total === null || total === undefined ? '—' : String(total);
}

function truncate(text, max) {
  var s = String(text || '');
  return s.length > max ? s.slice(0, max) + '…' : s;
}

function statusBadge(status) {
  if (status === 'ACTIVE') {
    return el('span', 'badge badge-active', 'ACTIVE');
  }
  if (status === 'INVALID') {
    return el('span', 'badge badge-invalid', 'INVALID');
  }
  return el('span', 'badge badge-neutral', status || '—');
}

/* -------------------------------------------------------------- 错误处理 */

function ApiError(status, code, message, chinese) {
  this.name = 'ApiError';
  this.status = status;
  this.code = code;
  this.message = message;
  this.chinese = chinese;
}
ApiError.prototype = Object.create(Error.prototype);

function chineseError(status, code, message, details) {
  if (status === 401) {
    return '鉴权失败：Token 无效或已过期，请重新输入。';
  }
  if (status === 404) {
    if (code === 'jkg_node_not_found') {
      return '节点不存在，可能已被移除。';
    }
    if (code === 'jkg_edge_not_found') {
      return '关系不存在，可能已被移除。';
    }
    return '请求的资源不存在。';
  }
  if (status === 422) {
    var detailMsg = '';
    if (Array.isArray(details) && details.length > 0 && details[0]) {
      detailMsg = details[0].msg || '';
    }
    return '请求参数不合法：' + (detailMsg || message || '请检查输入。');
  }
  if (status === 503) {
    if (code === 'jkg_disabled') {
      return '知识图谱未启用，请先在服务端开启后再操作。';
    }
    if (code === 'jkg_schema_not_ready') {
      return '知识图谱表结构尚未安装，需先运行独立安装器。';
    }
    return '服务暂不可用，请稍后重试。';
  }
  if (status === 0) {
    return '无法连接服务，请确认 JME 正在运行。';
  }
  return message || '请求失败（HTTP ' + status + '）。';
}

function handleUnauthorized() {
  token = '';
  writeToken('');
  var input = $('login-token');
  input.value = '';
  var errBox = $('login-error');
  errBox.textContent = 'Token 无效或已过期，请重新输入。';
  errBox.hidden = false;
  $('login-modal').hidden = false;
  input.focus();
}

/**
 * 统一请求：附 X-API-Token，解析错误信封，401 时清 token 并拉起登录框。
 * 成功时返回解析后的 JSON（可能是 {data} 信封、{data,meta} 列表信封或裸对象）。
 */
async function api(path, options) {
  var opts = options || {};
  var headers = { 'X-API-Token': token };
  if (opts.body) {
    headers['Content-Type'] = 'application/json';
  }
  var res;
  try {
    res = await fetch(API_BASE + path, {
      method: opts.method || 'GET',
      headers: headers,
      body: opts.body,
      // 管理台每次写后立即重读同一 URL；禁用 HTTP 缓存避免读到写前响应。
      cache: 'no-store',
    });
  } catch (err) {
    throw new ApiError(0, 'network', String(err && err.message), chineseError(0));
  }
  var payload = null;
  try {
    payload = await res.json();
  } catch (err) {
    payload = null;
  }
  if (res.status === 401) {
    handleUnauthorized();
    throw new ApiError(401, 'unauthorized', '', chineseError(401));
  }
  if (!res.ok) {
    var envelope = (payload && payload.error) || {};
    var chinese = chineseError(res.status, envelope.code, envelope.message, envelope.details);
    throw new ApiError(res.status, envelope.code || '', envelope.message || '', chinese);
  }
  return payload;
}

function toast(message, isError) {
  var box = $('toast');
  box.textContent = message;
  box.classList.toggle('is-error', !!isError);
  box.hidden = false;
  if (toastTimer) {
    window.clearTimeout(toastTimer);
  }
  toastTimer = window.setTimeout(function () {
    box.hidden = true;
  }, 2800);
}

function reportError(err) {
  if (err && err.status === 401) {
    return; // 登录框已经拉起并带提示。
  }
  var text = err && err.chinese ? err.chinese : '操作失败，请稍后重试。';
  toast(text, true);
}

/* ------------------------------------------------------------- 弹窗确认 */

function openConfirm(title, lines, confirmLabel, hint, onConfirm) {
  $('confirm-title').textContent = title;
  var body = $('confirm-body');
  clearText(body);
  lines.forEach(function (line) {
    body.appendChild(el('p', null, line));
  });
  if (hint) {
    body.appendChild(el('p', 'confirm-hint', hint));
  }
  confirmAction = onConfirm;
  $('btn-confirm-ok').textContent = confirmLabel || '确认执行';
  $('confirm-modal').hidden = false;
}

function closeConfirm() {
  confirmAction = null;
  $('confirm-modal').hidden = true;
}

/* --------------------------------------------------------------- 总览 */

function setStat(id, value, tone) {
  var node = $(id);
  node.textContent = value;
  node.classList.remove('is-ok', 'is-warn', 'is-danger');
  if (tone) {
    node.classList.add(tone);
  }
}

async function loadStatus() {
  var data = await api('/status');
  var ready = $('stat-ready');
  var note = $('stat-ready-note');
  ready.classList.remove('is-ok', 'is-warn', 'is-danger');
  if (data.state === 'ready') {
    ready.textContent = '已就绪';
    ready.classList.add('is-ok');
    note.textContent = '开关来源：' + (data.enabled_source || 'default');
  } else if (data.state === 'disabled') {
    ready.textContent = '未启用';
    ready.classList.add('is-warn');
    note.textContent = '需运维在服务端开启';
  } else if (data.state === 'schema_not_ready') {
    ready.textContent = '表未安装';
    ready.classList.add('is-danger');
    var missing = (data.missing_tables || []).length;
    note.textContent = missing > 0 ? '缺失 ' + missing + ' 张表' : '表结构未安装';
  } else {
    ready.textContent = '—';
    note.textContent = '';
  }
}

/** ACTIVE / INVALID 计数：meta.total 为 null 时显示「—」，绝不回落成 0。 */
async function loadCounts() {
  var active = await api('/nodes' + qs({ status: 'ACTIVE', page: 1, page_size: 1 }));
  setStat('stat-active', formatTotal(active.meta && active.meta.total), null);
  var invalid = await api('/nodes' + qs({ status: 'INVALID', page: 1, page_size: 1 }));
  setStat('stat-invalid', formatTotal(invalid.meta && invalid.meta.total), null);
}

async function loadOverview() {
  var data = await api('/overview');
  var counts = data.counts || {};
  setStat('stat-edges', formatTotal(data.valid_edges), null);
  var edgeNote = $('stat-edges-note');
  if (data.truncated) {
    edgeNote.textContent = '扫描范围内（已扫描 ' + data.scanned_edges + ' 条）';
  } else {
    edgeNote.textContent = '全表扫描，共 ' + data.scanned_edges + ' 条';
  }
  setStat('stat-sources', formatTotal(counts.sources), null);
}

async function loadOverviewBundle() {
  await Promise.all([loadStatus(), loadCounts(), loadOverview()]);
}

/* --------------------------------------------------------------- 列表 */

function listQuery() {
  var params = {
    page: listState.page,
    page_size: PAGE_SIZE,
  };
  if (listState.kind === 'nodes') {
    if (listState.q) {
      params.q = listState.q.slice(0, MAX_QUERY_LENGTH);
    }
    if (listState.status) {
      params.status = listState.status;
    }
    if (listState.entity_type) {
      params.entity_type = listState.entity_type;
    }
    return '/nodes' + qs(params);
  }
  // 关系列表：连同已失效的一起看，状态用列内徽标呈现。
  params.valid_only = 'false';
  return '/edges' + qs(params);
}

function renderNodeRow(item) {
  var tr = el('tr', 'row-clickable');
  if (item.node_id === selectedId) {
    tr.classList.add('is-selected');
  }
  tr.setAttribute('data-node-id', item.node_id);
  tr.appendChild(el('td', null, item.display_name || item.name || '—'));
  tr.appendChild(el('td', null, item.entity_type || '—'));
  var statusTd = el('td');
  statusTd.appendChild(statusBadge(item.status));
  tr.appendChild(statusTd);
  var idTd = el('td', 'mono', item.node_id);
  tr.appendChild(idTd);
  tr.appendChild(el('td', 'mono', formatTime(item.updated_at)));
  tr.addEventListener('click', function () {
    void selectNode(item.node_id);
  });
  return tr;
}

function renderEdgeRow(item) {
  var tr = el('tr');
  tr.appendChild(el('td', null, item.predicate || item.relation_type || '—'));
  tr.appendChild(el('td', 'mono', item.subject_id));
  tr.appendChild(el('td', 'mono', item.object_id));
  var statusTd = el('td');
  statusTd.appendChild(statusBadge(item.status));
  tr.appendChild(statusTd);
  tr.appendChild(
    el('td', null, item.is_valid ? '有效' : '无有效来源'),
  );
  tr.appendChild(el('td', null, item.source_count + ' / ' + item.valid_source_count));
  return tr;
}

function buildTable(headers) {
  var table = el('table');
  var thead = el('thead');
  var headRow = el('tr');
  headers.forEach(function (label) {
    headRow.appendChild(el('th', null, label));
  });
  thead.appendChild(headRow);
  table.appendChild(thead);
  table.appendChild(el('tbody'));
  return table;
}

function renderPageInfo(meta) {
  var info = $('page-info');
  var page = (meta && meta.page) || listState.page;
  if (!meta || meta.total === null || meta.total === undefined) {
    info.textContent = '第 ' + page + ' 页 · 总数未知';
  } else {
    var totalPages = meta.total_pages || 1;
    info.textContent = '第 ' + page + ' / ' + totalPages + ' 页 · 共 ' + meta.total + ' 条';
  }
  var prev = $('btn-prev');
  var next = $('btn-next');
  prev.disabled = page <= 1;
  if (meta && meta.total_pages !== null && meta.total_pages !== undefined) {
    next.disabled = page >= meta.total_pages;
  } else {
    // 总数未知时：只要本页满页就允许继续翻，绝不假装没有下一页。
    var items = meta && meta.page_size ? meta.page_size : PAGE_SIZE;
    next.disabled = !meta || (meta.dataCount || 0) < items;
  }
}

async function loadList() {
  var wrap = listState.kind === 'nodes' ? $('nodes-table') : $('edges-table');
  var other = listState.kind === 'nodes' ? $('edges-table') : $('nodes-table');
  clearText(wrap);
  clearText(other);
  other.hidden = true;
  wrap.hidden = false;

  var payload = await api(listQuery());
  var data = payload.data || [];
  var meta = payload.meta || {};
  meta.dataCount = data.length;

  if (data.length === 0) {
    $('list-empty').hidden = false;
    $('list-empty').textContent =
      listState.kind === 'nodes' ? '没有匹配的节点。' : '没有可显示的关系。';
  } else {
    $('list-empty').hidden = true;
    if (listState.kind === 'nodes') {
      var table = buildTable(['名称', '类型', '状态', '节点 ID', '更新时间']);
      var tbody = table.querySelector('tbody');
      data.forEach(function (item) {
        tbody.appendChild(renderNodeRow(item));
      });
      wrap.appendChild(table);
    } else {
      var edgeTable = buildTable(['谓词', '主体', '客体', '状态', '有效性', '来源（总/有效）']);
      var edgeBody = edgeTable.querySelector('tbody');
      data.forEach(function (item) {
        edgeBody.appendChild(renderEdgeRow(item));
      });
      wrap.appendChild(edgeTable);
    }
  }
  renderPageInfo(meta);
}

/* --------------------------------------------------------------- 图谱 */

function layoutGraph() {
  var groups = { PERSON: [], PROJECT: [], EVENT: [], OTHER: [] };
  graphNodes.forEach(function (node) {
    var key = groups[node.entity_type] ? node.entity_type : 'OTHER';
    groups[key].push(node);
  });
  var centers = {
    PERSON: { x: -210, y: -90 },
    PROJECT: { x: 210, y: -90 },
    EVENT: { x: 0, y: 150 },
    OTHER: { x: 0, y: -220 },
  };
  Object.keys(groups).forEach(function (key) {
    var list = groups[key];
    if (list.length === 0) {
      return;
    }
    var center = centers[key];
    var radius = 70 + Math.min(list.length, 60) * 5;
    list.forEach(function (node, index) {
      var angle = (index / list.length) * Math.PI * 2 - Math.PI / 2;
      node.x = center.x + Math.cos(angle) * radius;
      node.y = center.y + Math.sin(angle) * radius;
    });
  });
}

function applyView() {
  var layer = $('graph-layer');
  layer.setAttribute(
    'transform',
    'translate(' + view.x + ' ' + view.y + ') scale(' + view.k + ')',
  );
}

function initViewOnce() {
  if (view.inited) {
    return;
  }
  var stage = $('graph-stage');
  var width = stage.clientWidth || 800;
  var height = stage.clientHeight || 480;
  view.x = width / 2;
  view.y = height / 2;
  view.k = 1;
  view.inited = true;
  applyView();
}

function neighborIdsOf(id) {
  var set = new Set();
  graphEdges.forEach(function (edge) {
    if (edge.subject_id === id) {
      set.add(edge.object_id);
    }
    if (edge.object_id === id) {
      set.add(edge.subject_id);
    }
  });
  set.delete(id);
  return set;
}

function highlightGraph() {
  var nodes = $('graph-layer').querySelectorAll('.graph-node');
  var neighbors = selectedId ? neighborIdsOf(selectedId) : null;
  nodes.forEach(function (g) {
    var id = g.getAttribute('data-node-id');
    g.classList.remove('is-selected', 'is-neighbor', 'is-dim');
    if (!selectedId) {
      return;
    }
    if (id === selectedId) {
      g.classList.add('is-selected');
    } else if (neighbors.has(id)) {
      g.classList.add('is-neighbor');
    } else {
      g.classList.add('is-dim');
    }
  });
  var lines = $('graph-layer').querySelectorAll('.graph-edge');
  lines.forEach(function (line) {
    line.classList.remove('is-hot', 'is-dim');
    if (!selectedId) {
      return;
    }
    var subject = line.getAttribute('data-subject');
    var object = line.getAttribute('data-object');
    if (subject === selectedId || object === selectedId) {
      line.classList.add('is-hot');
    } else {
      line.classList.add('is-dim');
    }
  });
}

function entityClass(entityType) {
  if (entityType === 'PERSON') {
    return 'node-person';
  }
  if (entityType === 'PROJECT') {
    return 'node-project';
  }
  if (entityType === 'EVENT') {
    return 'node-event';
  }
  return 'node-other';
}

function renderGraph() {
  var layer = $('graph-layer');
  clearText(layer);
  var emptyBox = $('graph-empty');
  var stage = $('graph-stage');
  if (graphNodes.length === 0) {
    stage.hidden = true;
    emptyBox.hidden = false;
    return;
  }
  stage.hidden = false;
  emptyBox.hidden = true;

  layoutGraph();

  graphEdges.forEach(function (edge) {
    var from = graphNodeById.get(edge.subject_id);
    var to = graphNodeById.get(edge.object_id);
    if (!from || !to) {
      return; // 端点不在当前节点筛选结果内，不画悬空边。
    }
    var line = svgEl('line');
    line.setAttribute('x1', from.x);
    line.setAttribute('y1', from.y);
    line.setAttribute('x2', to.x);
    line.setAttribute('y2', to.y);
    line.setAttribute('class', 'graph-edge' + (edge.status !== 'ACTIVE' ? ' is-inactive' : ''));
    line.setAttribute('data-subject', edge.subject_id);
    line.setAttribute('data-object', edge.object_id);
    layer.appendChild(line);
  });

  graphNodes.forEach(function (node) {
    var g = svgEl('g');
    g.setAttribute('class', 'graph-node');
    g.setAttribute('data-node-id', node.id);
    g.setAttribute('role', 'button');
    g.setAttribute('aria-label', node.display_name || node.id);
    if (node.status !== 'ACTIVE') {
      g.classList.add('is-inactive');
    }
    var circle = svgEl('circle');
    circle.setAttribute('cx', node.x);
    circle.setAttribute('cy', node.y);
    circle.setAttribute('r', 16);
    circle.setAttribute('class', entityClass(node.entity_type));
    g.appendChild(circle);
    var label = svgEl('text');
    label.setAttribute('x', node.x);
    label.setAttribute('y', node.y + 30);
    label.setAttribute('text-anchor', 'middle');
    label.textContent = truncate(node.display_name || node.id, 12);
    g.appendChild(label);
    layer.appendChild(g);
  });

  highlightGraph();
}

async function loadGraph() {
  var nodeParams = {
    page: 1,
    page_size: GRAPH_PAGE_SIZE,
    status: listState.status || undefined,
    entity_type: listState.entity_type || undefined,
  };
  var nodePayload = await api('/nodes' + qs(nodeParams));
  graphNodes = (nodePayload.data || []).map(function (item) {
    return {
      id: item.node_id,
      entity_type: item.entity_type,
      display_name: item.display_name || item.name,
      status: item.status,
      x: 0,
      y: 0,
    };
  });
  graphNodeById = new Map();
  graphNodes.forEach(function (node) {
    graphNodeById.set(node.id, node);
  });

  var edgePayload = await api(
    '/edges' + qs({ page: 1, page_size: GRAPH_PAGE_SIZE, valid_only: 'false' }),
  );
  graphEdges = (edgePayload.data || []).map(function (item) {
    return {
      id: item.edge_id,
      subject_id: item.subject_id,
      object_id: item.object_id,
      status: item.status,
    };
  });

  var hint = $('left-hint');
  var total = nodePayload.meta ? nodePayload.meta.total : null;
  if (total !== null && total !== undefined && total > GRAPH_PAGE_SIZE) {
    hint.textContent = '仅渲染前 ' + GRAPH_PAGE_SIZE + ' 个节点（共 ' + total + '）';
  } else if (nodePayload.meta && nodePayload.meta.truncated) {
    hint.textContent = '服务端扫描截断，图谱不完整';
  } else {
    hint.textContent = '';
  }

  if (selectedId && !graphNodeById.has(selectedId)) {
    selectedId = null;
  }
  renderGraph();
  initViewOnce();
  applyView();
}

/* --------------------------------------------------------------- 详情 */

function nodeName(id) {
  var found = graphNodeById.get(id);
  return found ? found.display_name : id;
}

function attrRow(list, label, value) {
  var row = el('div', 'attr-row');
  row.appendChild(el('dt', null, label));
  row.appendChild(el('dd', null, value === undefined || value === null || value === '' ? '—' : value));
  list.appendChild(row);
}

function renderDetail(payload) {
  $('detail-empty').hidden = true;
  $('detail-body').hidden = false;

  var node = payload.node || {};
  detailNode = node;
  var renameInput = $('rename-input');
  if (document.activeElement !== renameInput) {
    renameInput.value = node.display_name || node.name || '';
  }
  $('detail-name').textContent = node.display_name || node.name || '—';
  var badge = $('detail-status');
  clearText(badge);
  badge.appendChild(statusBadge(node.status));
  $('detail-type').textContent =
    (node.entity_type || '—') + ' · 灵敏度 ' + (node.sensitivity || 'PUBLIC');

  var toggle = $('btn-toggle-node');
  if (node.status === 'ACTIVE') {
    toggle.textContent = '隐藏节点';
    toggle.className = 'btn btn-danger';
  } else {
    toggle.textContent = '恢复节点';
    toggle.className = 'btn btn-secondary';
  }

  var attrs = $('detail-attrs');
  clearText(attrs);
  attrRow(attrs, '节点 ID', node.node_id);
  attrRow(attrs, '名称', node.display_name);
  attrRow(attrs, '规范名', node.canonical_name);
  attrRow(attrs, '归一键', node.normalized_key);
  attrRow(attrs, '类型', node.entity_type);
  attrRow(attrs, '状态', node.status);
  attrRow(attrs, '代次', node.generation);
  attrRow(attrs, '来源记忆', node.source_memory_id);
  attrRow(attrs, '来源状态', node.source_memory_status || '—');
  attrRow(attrs, '来源有效', node.source_memory_valid ? '是' : '否');
  attrRow(attrs, '创建时间', formatTime(node.created_at));
  attrRow(attrs, '更新时间', formatTime(node.updated_at));
  if (node.name_redacted) {
    attrRow(attrs, '名称', '已按治理规则遮蔽');
  }
  if (node.metadata_redacted) {
    attrRow(attrs, '元数据', '已按治理规则遮蔽');
  } else if (node.metadata && Object.keys(node.metadata).length > 0) {
    attrRow(attrs, '元数据', JSON.stringify(node.metadata));
  }

  // 关联边：出边 + 入边，逐条可隐藏 / 恢复。
  var outgoing = payload.outgoing_edges || [];
  var incoming = payload.incoming_edges || [];
  var allEdges = outgoing
    .map(function (edge) {
      return { edge: edge, direction: '出边' };
    })
    .concat(
      incoming.map(function (edge) {
        return { edge: edge, direction: '入边' };
      }),
    );

  var edgeTotal = $('edge-total');
  if (payload.edge_total === null || payload.edge_total === undefined) {
    edgeTotal.textContent = '总数未知';
  } else {
    edgeTotal.textContent = String(payload.edge_total);
  }
  var truncNote = $('edge-truncated');
  truncNote.hidden = !payload.edges_truncated;
  if (payload.edges_truncated) {
    truncNote.textContent = '关联边过多，仅显示前 ' + allEdges.length + ' 条。';
  }

  var edgeList = $('detail-edges');
  clearText(edgeList);
  $('edges-empty').hidden = allEdges.length > 0;
  allEdges.forEach(function (entry) {
    var edge = entry.edge;
    var item = el('li', 'edge-item');
    var main = el('div', 'edge-main');
    var head = el('div');
    head.appendChild(el('span', 'edge-pred', entry.direction + ' · ' + edge.predicate));
    head.appendChild(document.createTextNode(' '));
    head.appendChild(statusBadge(edge.status));
    main.appendChild(head);
    var ends = el(
      'div',
      'edge-endpoints',
      nodeName(edge.subject_id) + ' → ' + nodeName(edge.object_id) +
        '（来源 ' + edge.source_count + ' / 有效 ' + edge.valid_source_count + '）',
    );
    main.appendChild(ends);
    item.appendChild(main);

    var action = el('button', 'btn btn-small ' + (edge.status === 'ACTIVE' ? 'btn-danger' : 'btn-secondary'));
    action.type = 'button';
    action.textContent = edge.status === 'ACTIVE' ? '隐藏' : '恢复';
    action.addEventListener('click', function () {
      void toggleEdge(edge, action);
    });
    item.appendChild(action);
    edgeList.appendChild(item);
  });

  // 来源记忆只读摘要：只显示 memory_id / 状态 / 有效性，绝不展示正文。
  var sourceList = $('detail-sources');
  clearText(sourceList);
  (payload.sources || []).forEach(function (source) {
    var item = el('li', 'source-item' + (source.is_valid ? '' : ' is-invalid'));
    var main = el('div', 'source-main');
    main.appendChild(el('div', 'edge-pred', source.memory_id));
    main.appendChild(
      el(
        'div',
        'source-meta',
        '状态 ' + (source.memory_status || '—') + ' · ' + (source.is_valid ? '有效' : '已失效'),
      ),
    );
    item.appendChild(main);
    sourceList.appendChild(item);
  });
}

async function loadDetail(id) {
  var payload = await api('/nodes/' + encodeURIComponent(id));
  if (selectedId !== id) {
    return; // 用户已经点了别的节点，丢弃过期响应。
  }
  renderDetail(payload.data);
}

function updateRowSelection() {
  var rows = $('nodes-table').querySelectorAll('tr[data-node-id]');
  rows.forEach(function (row) {
    row.classList.toggle('is-selected', row.getAttribute('data-node-id') === selectedId);
  });
}

async function selectNode(id) {
  selectedId = id;
  highlightGraph();
  updateRowSelection();
  try {
    await loadDetail(id);
  } catch (err) {
    reportError(err);
  }
}

function clearSelection() {
  selectedId = null;
  highlightGraph();
  updateRowSelection();
  $('detail-body').hidden = true;
  $('detail-empty').hidden = false;
}

/* ------------------------------------------------------------- 写操作 */

async function afterWrite(focusId) {
  // 每次成功写入后：总览 + 列表 + 图谱 + 详情一起刷新。
  // 默认刷新当前选中节点；调用方也可显式传入目标 id。
  // 隐藏节点后它不再出现在 ACTIVE 图谱里，loadGraph 会清空 selectedId，
  // 因此不能依赖刷新后的选中态来决定是否重载详情。
  var keepId = focusId || selectedId;
  try {
    await loadOverviewBundle();
  } catch (err) {
    reportError(err);
  }
  try {
    await loadList();
  } catch (err) {
    reportError(err);
  }
  try {
    await loadGraph();
  } catch (err) {
    reportError(err);
  }
  if (keepId) {
    try {
      selectedId = keepId;
      await loadDetail(keepId);
      updateRowSelection();
      highlightGraph();
    } catch (err) {
      reportError(err);
    }
  }
}

async function renameNode() {
  if (!selectedId || busy.rename) {
    return;
  }
  var input = $('rename-input');
  var name = input.value.trim();
  if (!name) {
    toast('名称不能为空。', true);
    return;
  }
  if (name.length > 200) {
    toast('名称不能超过 200 个字符。', true);
    return;
  }
  busy.rename = true;
  $('btn-rename').disabled = true;
  var targetId = selectedId;
  try {
    await api('/nodes/' + encodeURIComponent(targetId), {
      method: 'PATCH',
      body: JSON.stringify({ display_name: name }),
    });
    toast('已保存名称');
    await afterWrite(targetId);
  } catch (err) {
    reportError(err);
  } finally {
    busy.rename = false;
    $('btn-rename').disabled = false;
  }
}

async function toggleNode() {
  if (!selectedId || busy.toggleNode) {
    return;
  }
  var next = detailNode && detailNode.status === 'ACTIVE' ? 'INVALID' : 'ACTIVE';
  busy.toggleNode = true;
  $('btn-toggle-node').disabled = true;
  var targetId = selectedId;
  try {
    var payload = await api('/nodes/' + encodeURIComponent(targetId), {
      method: 'PATCH',
      body: JSON.stringify({ status: next }),
    });
    var data = (payload && payload.data) || {};
    if (next === 'INVALID') {
      toast(
        '已隐藏节点' +
          (typeof data.edges_invalidated === 'number' && data.edges_invalidated > 0
            ? '，同时失效 ' + data.edges_invalidated + ' 条关联边'
            : ''),
      );
    } else {
      toast('已恢复节点；关联边不会自动恢复，需在边列表逐条恢复。');
    }
    await afterWrite(targetId);
  } catch (err) {
    reportError(err);
  } finally {
    busy.toggleNode = false;
    $('btn-toggle-node').disabled = false;
  }
}

async function toggleEdge(edge, button) {
  var next = edge.status === 'ACTIVE' ? 'INVALID' : 'ACTIVE';
  button.disabled = true;
  try {
    await api('/edges/' + encodeURIComponent(edge.edge_id), {
      method: 'PATCH',
      body: JSON.stringify({ status: next }),
    });
    toast(next === 'INVALID' ? '已隐藏关联边' : '已恢复关联边');
    await afterWrite(selectedId);
  } catch (err) {
    reportError(err);
  } finally {
    if (button.isConnected) {
      button.disabled = false;
    }
  }
}

async function runSyncTick() {
  if (busy.sync) {
    return;
  }
  busy.sync = true;
  var btn = $('btn-sync');
  btn.disabled = true;
  try {
    var data = await api('/sync/tick' + qs({ limit: 200 }), { method: 'POST' });
    if (data.skipped) {
      toast('同步跳过：' + (data.state || '当前不可用'));
    } else {
      toast(
        '同步完成：处理 ' + data.memories_processed + ' 条记忆，' +
          '失效 ' + data.edges_invalidated + ' 条边，恢复 ' + data.edges_reactivated + ' 条边' +
          (data.errors && data.errors.length > 0 ? '（' + data.errors.length + ' 条错误）' : ''),
      );
    }
    await afterWrite();
  } catch (err) {
    reportError(err);
  } finally {
    busy.sync = false;
    btn.disabled = false;
  }
}

async function runStaleReconcile() {
  if (busy.stale) {
    return;
  }
  busy.stale = true;
  $('btn-stale').disabled = true;
  try {
    var preview = await api('/sync/reconcile-stale-nodes' + qs({ dry_run: 'true' }), {
      method: 'POST',
    });
    var lines = [
      '规则版本：' + (preview.rule_version || '—'),
      '扫描 ACTIVE 节点：' + preview.scanned_nodes + ' / ' + preview.scanned_total,
      '将失效节点：' + (preview.nodes_invalidated || []).length + ' 个',
      '将失效关系：' + (preview.edges_invalidated || []).length + ' 条',
    ];
    (preview.nodes_invalidated || []).slice(0, 10).forEach(function (id) {
      lines.push('· ' + id);
    });
    if ((preview.nodes_invalidated || []).length > 10) {
      lines.push('… 其余 ' + ((preview.nodes_invalidated || []).length - 10) + ' 个见服务端日志');
    }
    var skippedKeys = Object.keys(preview.skipped || {});
    if (skippedKeys.length > 0) {
      lines.push(
        '跳过（无法判定）：' +
          skippedKeys
            .map(function (key) {
              return key + '=' + preview.skipped[key];
            })
            .join('，'),
      );
    }
    var hint = null;
    if (preview.next_offset !== null && preview.next_offset !== undefined) {
      hint = '还有更多 ACTIVE 节点未覆盖（next_offset=' + preview.next_offset + '），执行后可再次演练。';
    }
    var nothingToDo =
      (preview.nodes_invalidated || []).length === 0 &&
      (preview.edges_invalidated || []).length === 0;
    if (nothingToDo) {
      hint = '本次扫描没有需要失效的节点。';
    }

    openConfirm(
      '陈旧节点演练（dry run）',
      lines,
      nothingToDo ? '无需执行' : '二次确认执行',
      hint,
      nothingToDo
        ? null
        : async function () {
            closeConfirm();
            try {
              var result = await api('/sync/reconcile-stale-nodes' + qs({ dry_run: 'false' }), {
                method: 'POST',
              });
              toast(
                '已执行：失效节点 ' + (result.nodes_invalidated || []).length +
                  ' 个，失效关系 ' + (result.edges_invalidated || []).length + ' 条',
              );
              await afterWrite();
            } catch (err) {
              reportError(err);
            }
          },
    );
  } catch (err) {
    reportError(err);
  } finally {
    busy.stale = false;
    $('btn-stale').disabled = false;
  }
}

/* --------------------------------------------------------------- 登录 */

async function login() {
  var input = $('login-token');
  var value = input.value.trim();
  var errBox = $('login-error');
  if (!value) {
    errBox.textContent = '请输入 Token。';
    errBox.hidden = false;
    return;
  }
  token = value;
  writeToken(value);
  errBox.hidden = true;
  input.value = '';
  $('login-modal').hidden = true;
  await bootstrap();
}

function logout() {
  token = '';
  writeToken('');
  selectedId = null;
  graphNodes = [];
  graphEdges = [];
  graphNodeById = new Map();
  clearText($('graph-layer'));
  $('graph-stage').hidden = true;
  $('graph-empty').hidden = false;
  clearText($('nodes-table'));
  clearText($('edges-table'));
  $('list-empty').hidden = true;
  $('page-info').textContent = '—';
  $('detail-body').hidden = true;
  $('detail-empty').hidden = false;
  setStat('stat-ready', '—', null);
  $('stat-ready-note').textContent = '';
  setStat('stat-active', '—', null);
  setStat('stat-invalid', '—', null);
  setStat('stat-edges', '—', null);
  $('stat-edges-note').textContent = '';
  setStat('stat-sources', '—', null);
  $('left-hint').textContent = '';
  $('login-token').value = '';
  $('login-error').hidden = true;
  $('login-modal').hidden = false;
  $('login-token').focus();
}

async function bootstrap() {
  try {
    await loadOverviewBundle();
    await Promise.all([loadList(), loadGraph()]);
  } catch (err) {
    reportError(err);
  }
}

/* ----------------------------------------------------------- 视图切换 */

function switchLeftView(kind) {
  var isGraph = kind === 'graph';
  $('graph-view').hidden = !isGraph;
  $('list-view').hidden = isGraph;
  $('tab-graph').classList.toggle('is-active', isGraph);
  $('tab-graph').setAttribute('aria-selected', String(isGraph));
  $('tab-list').classList.toggle('is-active', !isGraph);
  $('tab-list').setAttribute('aria-selected', String(!isGraph));
  if (isGraph) {
    $('left-hint').textContent = graphNodes.length > 0 && graphNodes.length < 100
      ? '滚轮缩放 · 拖拽平移 · 点击节点看详情'
      : $('left-hint').textContent;
  }
}

function switchListKind(kind) {
  listState.kind = kind;
  listState.page = 1;
  $('list-tab-nodes').classList.toggle('is-active', kind === 'nodes');
  $('list-tab-nodes').setAttribute('aria-selected', String(kind === 'nodes'));
  $('list-tab-edges').classList.toggle('is-active', kind === 'edges');
  $('list-tab-edges').setAttribute('aria-selected', String(kind === 'edges'));
  loadList().catch(reportError);
}

function applyFiltersAndReload() {
  listState.q = $('filter-q').value.trim();
  listState.status = $('filter-status').value;
  listState.entity_type = $('filter-type').value;
  listState.page = 1;
  Promise.all([
    loadList().catch(reportError),
    loadGraph().catch(reportError),
    loadCounts().catch(reportError),
  ]);
}

/* --------------------------------------------------------------- 图谱交互 */

function bindGraphInteractions() {
  var svg = $('graph-svg');
  var stage = $('graph-stage');
  var dragging = false;
  var moved = 0;
  var lastX = 0;
  var lastY = 0;
  // pointer capture 会把 pointerup 的 target 改写成 svg，
  // 因此在 pointerdown 时记下真正命中的元素，点击判定用它。
  var downTarget = null;

  svg.addEventListener(
    'wheel',
    function (event) {
      event.preventDefault();
      var rect = svg.getBoundingClientRect();
      var px = event.clientX - rect.left;
      var py = event.clientY - rect.top;
      var factor = event.deltaY < 0 ? 1.12 : 1 / 1.12;
      var nextK = Math.min(4, Math.max(0.2, view.k * factor));
      view.x = px - ((px - view.x) * nextK) / view.k;
      view.y = py - ((py - view.y) * nextK) / view.k;
      view.k = nextK;
      applyView();
    },
    { passive: false },
  );

  svg.addEventListener('pointerdown', function (event) {
    dragging = true;
    moved = 0;
    downTarget = event.target;
    lastX = event.clientX;
    lastY = event.clientY;
    stage.classList.add('is-panning');
    if (svg.setPointerCapture) {
      svg.setPointerCapture(event.pointerId);
    }
  });

  svg.addEventListener('pointermove', function (event) {
    if (!dragging) {
      return;
    }
    var dx = event.clientX - lastX;
    var dy = event.clientY - lastY;
    moved += Math.abs(dx) + Math.abs(dy);
    lastX = event.clientX;
    lastY = event.clientY;
    view.x += dx;
    view.y += dy;
    applyView();
  });

  function endDrag(event) {
    if (!dragging) {
      return;
    }
    dragging = false;
    stage.classList.remove('is-panning');
    if (moved < 6) {
      // 视为点击：命中节点则选中，点空白则清除高亮。
      var target = downTarget;
      downTarget = null;
      var nodeGroup = target && target.closest ? target.closest('.graph-node') : null;
      if (nodeGroup) {
        void selectNode(nodeGroup.getAttribute('data-node-id'));
      } else if (target === svg || (target && target.id === 'graph-layer')) {
        clearSelection();
      }
    }
  }

  svg.addEventListener('pointerup', endDrag);
  svg.addEventListener('pointercancel', function () {
    dragging = false;
    stage.classList.remove('is-panning');
  });
}

/* --------------------------------------------------------------- 绑定 */

function bindUi() {
  $('btn-login').addEventListener('click', function () {
    void login();
  });
  $('login-token').addEventListener('keydown', function (event) {
    if (event.key === 'Enter') {
      void login();
    }
  });
  $('btn-logout').addEventListener('click', logout);

  $('tab-graph').addEventListener('click', function () {
    switchLeftView('graph');
  });
  $('tab-list').addEventListener('click', function () {
    switchLeftView('list');
  });
  $('list-tab-nodes').addEventListener('click', function () {
    switchListKind('nodes');
  });
  $('list-tab-edges').addEventListener('click', function () {
    switchListKind('edges');
  });

  $('btn-search').addEventListener('click', applyFiltersAndReload);
  $('filter-q').addEventListener('keydown', function (event) {
    if (event.key === 'Enter') {
      applyFiltersAndReload();
    }
  });
  $('filter-status').addEventListener('change', applyFiltersAndReload);
  $('filter-type').addEventListener('change', applyFiltersAndReload);

  $('btn-prev').addEventListener('click', function () {
    if (listState.page > 1) {
      listState.page -= 1;
      loadList().catch(reportError);
    }
  });
  $('btn-next').addEventListener('click', function () {
    listState.page += 1;
    loadList().catch(reportError);
  });

  $('btn-rename').addEventListener('click', function () {
    void renameNode();
  });
  $('btn-toggle-node').addEventListener('click', function () {
    void toggleNode();
  });

  $('btn-sync').addEventListener('click', function () {
    void runSyncTick();
  });
  $('btn-stale').addEventListener('click', function () {
    void runStaleReconcile();
  });

  $('btn-confirm-cancel').addEventListener('click', closeConfirm);
  $('btn-confirm-ok').addEventListener('click', function () {
    if (confirmAction) {
      var action = confirmAction;
      $('btn-confirm-ok').disabled = true;
      Promise.resolve()
        .then(action)
        .finally(function () {
          $('btn-confirm-ok').disabled = false;
        });
    } else {
      closeConfirm();
    }
  });

  bindGraphInteractions();
}

function main() {
  bindUi();
  if (token) {
    void bootstrap();
  } else {
    $('login-modal').hidden = false;
    $('login-token').focus();
  }
}

main();
