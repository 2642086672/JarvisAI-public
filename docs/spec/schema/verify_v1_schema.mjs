// JarvisAI V1.0 数据库结构自检
// 用途：用 Node.js 内置 SQLite（node:sqlite）执行 v1_init.sql，验证建表、约束、
//       外键、FTS5 触发器、示例账本计算、删除策略与备份导出。
// 特点：不依赖 Expo，不访问网络，不写入项目目录（备份文件写入系统临时目录并删除）。
// 运行：node docs/spec/schema/verify_v1_schema.mjs
// 要求：Node.js >= 22.13（node:sqlite）

import { DatabaseSync } from 'node:sqlite';
import { readFileSync, rmSync, existsSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';

const here = dirname(fileURLToPath(import.meta.url));
const schemaSql = readFileSync(join(here, 'v1_init.sql'), 'utf8');

let passCount = 0;
function pass(name) {
  passCount += 1;
  console.log(`PASS  ${name}`);
}
function check(name, fn) {
  fn();
  pass(name);
}
function mustFail(name, fn) {
  let failed = false;
  try {
    fn();
  } catch {
    failed = true;
  }
  assert.ok(failed, `${name}：本应被拒绝，但执行成功`);
  pass(`${name}（按预期被拒绝）`);
}

const db = new DatabaseSync(':memory:');
db.exec('PRAGMA foreign_keys = ON;');
db.exec(schemaSql);

const one = (sql, ...params) => db.prepare(sql).get(...params);
const all = (sql, ...params) => db.prepare(sql).all(...params);
function insert(table, row) {
  const keys = Object.keys(row);
  const sql = `INSERT INTO ${table} (${keys.join(',')}) VALUES (${keys.map(() => '?').join(',')})`;
  return db.prepare(sql).run(...Object.values(row));
}

const T = Date.UTC(2026, 10, 9, 2, 0, 0);

check('user_version 为 1', () => {
  assert.equal(one('PRAGMA user_version').user_version, 1);
});

check('业务表齐全（12 张）', () => {
  const names = all(
    "SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' AND name NOT LIKE 'memories_fts%' ORDER BY name"
  ).map((r) => r.name);
  assert.deepEqual(names, [
    'api_usage_logs', 'app_settings', 'budget_overrides', 'budget_periods', 'budget_reservations',
    'conversations', 'memories', 'memory_candidates', 'messages', 'model_prices', 'models', 'providers',
  ]);
});

check('FTS5 虚拟表与 3 个同步触发器存在', () => {
  assert.ok(one("SELECT name FROM sqlite_master WHERE type='table' AND name='memories_fts'"));
  assert.equal(all("SELECT name FROM sqlite_master WHERE type='trigger' AND name LIKE 'trg_memories_%'").length, 3);
});

check('初始数据：开发账本 200 元，默认设置 17 项', () => {
  assert.equal(one("SELECT total_micro_cny FROM budget_periods WHERE id='bp_dev_once'").total_micro_cny, 200000000);
  assert.equal(one('SELECT COUNT(*) AS n FROM app_settings').n, 17);
});

check('密钥相关字段不存在（忽略注释后扫描）', () => {
  const code = schemaSql.split('\n').map((line) => line.replace(/--.*$/, '')).join('\n');
  assert.doesNotMatch(code, /\b(api_?key|secret|authorization|password|bearer)\b/i);
});

// ---- 示例数据：DeepSeek 官方价格（2026-11-09 抓取，录入前需复核） ----
insert('providers', {
  id: 'prov_ds', name: 'DeepSeek', vendor_preset: 'deepseek', base_url: 'https://api.deepseek.com',
  supports_stream_usage: 1,
  peak_schedule_json: JSON.stringify({
    timezone: 'Asia/Shanghai',
    peak: [{ days: [1, 2, 3, 4, 5], windows: [['09:00', '12:00'], ['14:00', '18:00']] }],
  }),
  created_at: T, updated_at: T,
});
check('服务商写入（含峰谷 JSON）', () => {
  assert.equal(one("SELECT COUNT(*) AS n FROM providers WHERE id='prov_ds'").n, 1);
  assert.equal(one("SELECT chat_completions_path, models_path, supports_usage FROM providers WHERE id='prov_ds'").chat_completions_path, '/chat/completions');
});

insert('providers', {
  id: 'prov_custom', name: 'Custom Provider', vendor_preset: 'custom', base_url: 'https://api.example.com',
  chat_completions_path: '/v1/chat/completions', models_path: '/v1/models',
  supports_stream: 0, supports_usage: 0, supports_stream_usage: 0, supports_models_endpoint: 0,
  created_at: T, updated_at: T,
});
check('自定义 Provider 可配置路径与能力', () => {
  const p = one("SELECT * FROM providers WHERE id='prov_custom'");
  assert.equal(p.chat_completions_path, '/v1/chat/completions');
  assert.equal(p.models_path, '/v1/models');
  assert.equal(p.supports_stream, 0);
  assert.equal(p.supports_usage, 0);
  assert.equal(p.supports_stream_usage, 0);
  assert.equal(p.supports_models_endpoint, 0);
});
mustFail('对话路径必须以 / 开头', () => insert('providers', {
  id: 'prov_bad_path1', name: 'bad path 1', vendor_preset: 'custom', base_url: 'https://x.example',
  chat_completions_path: 'v1/chat/completions', created_at: T, updated_at: T,
}));
mustFail('模型列表路径必须以 / 开头', () => insert('providers', {
  id: 'prov_bad_path2', name: 'bad path 2', vendor_preset: 'custom', base_url: 'https://x.example',
  models_path: 'v1/models', created_at: T, updated_at: T,
}));

insert('models', {
  id: 'mdl_flash', provider_id: 'prov_ds', api_model_id: 'deepseek-flash', display_name: 'DeepSeek Flash',
  role_tag: 'fast', enabled: 1, context_window_tokens: 1000000, max_output_tokens: 384000,
  thinking_mode: 'disabled', created_at: T, updated_at: T,
});
const OFF = { input: 1, cacheHit: 0.02, output: 4 };
const PEAK = { input: 2, cacheHit: 0.04, output: 8 };
const SRC = 'https://api-docs.deepseek.com/zh-cn/quick_start/pricing（2026-11-09 抓取）';
insert('model_prices', {
  id: 'pr_flash_off', model_id: 'mdl_flash', time_band: 'off_peak', currency: 'CNY',
  input_price_per_mtok: OFF.input, cache_hit_price_per_mtok: OFF.cacheHit, output_price_per_mtok: OFF.output,
  effective_from: T, source_type: 'official_page', source_note: SRC, created_at: T,
});
insert('model_prices', {
  id: 'pr_flash_peak', model_id: 'mdl_flash', time_band: 'peak', currency: 'CNY',
  input_price_per_mtok: PEAK.input, cache_hit_price_per_mtok: PEAK.cacheHit, output_price_per_mtok: PEAK.output,
  effective_from: T, source_type: 'official_page', source_note: SRC, created_at: T,
});

insert('conversations', { id: 'conv_1', title: '测试会话', model_id: 'mdl_flash', ledger: 'runtime', created_at: T, updated_at: T });
insert('messages', { id: 'msg_u1', conversation_id: 'conv_1', seq: 1, role: 'user', content: '你好', status: 'done', created_at: T, updated_at: T });
insert('messages', {
  id: 'msg_a1', conversation_id: 'conv_1', seq: 2, role: 'assistant', content: '', status: 'streaming',
  model_id: 'mdl_flash', model_name_snapshot: 'DeepSeek Flash', created_at: T, updated_at: T,
});

const RT_START = Date.UTC(2026, 9, 31, 16, 0, 0); // 2026-11-01 00:00 北京时间
const RT_END = Date.UTC(2026, 10, 30, 16, 0, 0);  // 2026-12-01 00:00 北京时间
insert('budget_periods', {
  id: 'bp_rt_2026_11', ledger: 'runtime', period_key: '2026-11', period_start_at: RT_START, period_end_at: RT_END,
  total_micro_cny: 100000000, created_at: T, updated_at: T,
});
for (const key of ['2026-01', '2026-06', '2026-12']) {
  insert('budget_periods', {
    id: `bp_rt_${key.replace('-', '_')}`, ledger: 'runtime', period_key: key,
    period_start_at: T, total_micro_cny: 1, created_at: T, updated_at: T,
  });
}
check('运行账本月份 2026-01 可接受', () => {
  assert.equal(one("SELECT COUNT(*) AS n FROM budget_periods WHERE period_key='2026-01'").n, 1);
});
check('运行账本月份 2026-06 可接受', () => {
  assert.equal(one("SELECT COUNT(*) AS n FROM budget_periods WHERE period_key='2026-06'").n, 1);
});
check('运行账本月份 2026-12 可接受', () => {
  assert.equal(one("SELECT COUNT(*) AS n FROM budget_periods WHERE period_key='2026-12'").n, 1);
});

// 一次已结算的 App 调用：输入 1200（命中缓存 800），输出 300，离峰价
// 费用（micro-CNY）= 未命中输入 400×1 + 命中 800×0.02 + 输出 300×4 = 1616
const miss = 400, hit = 800, out = 300;
const costMicro = Math.round(miss * OFF.input + hit * OFF.cacheHit + out * OFF.output);
check('费用公式：micro-CNY 计算结果为 1616', () => assert.equal(costMicro, 1616));
insert('api_usage_logs', {
  id: 'use_1', created_at: T, period_id: 'bp_rt_2026_11', ledger: 'runtime', entry_source: 'app',
  request_status: 'success', usage_source: 'provider', provider_id: 'prov_ds', provider_name: 'DeepSeek',
  model_id: 'mdl_flash', model_name: 'DeepSeek Flash', api_model_id: 'deepseek-flash',
  conversation_id: 'conv_1', message_id: 'msg_a1', attempt_no: 1,
  input_tokens: miss + hit, cached_input_tokens: hit, output_tokens: out,
  original_currency: 'CNY', original_amount_micro: costMicro, cost_micro_cny: costMicro, latency_ms: 1800,
});

// 一笔在途预留：输入估算 1000 token，最大输出 2048（按峰价上限预留）
// 预留（micro-CNY）= 1000×2 + 2048×8 = 18384
insert('budget_reservations', {
  id: 'rsv_1', period_id: 'bp_rt_2026_11', ledger: 'runtime', provider_id: 'prov_ds', provider_name: 'DeepSeek',
  model_id: 'mdl_flash', model_name: 'DeepSeek Flash', api_model_id: 'deepseek-flash', conversation_id: 'conv_1',
  price_id: 'pr_flash_peak', time_band: 'peak', price_currency: 'CNY',
  input_price_per_mtok: 2, cache_hit_price_per_mtok: 0.04, output_price_per_mtok: 8, fx_usd_cny: null,
  reserved_micro_cny: 18384, input_tokens_estimated: 1000, max_output_tokens: 2048,
  created_at: T, expires_at: T + 120000,
});

// 开发账本：手动登记 OpenCode 费用 50 元
insert('api_usage_logs', {
  id: 'use_dev_manual', created_at: T, period_id: 'bp_dev_once', ledger: 'dev', entry_source: 'manual',
  request_status: 'success', usage_source: 'manual', provider_name: 'OpenCode（手动登记）',
  model_name: '手动登记', api_model_id: '-', original_currency: 'CNY', original_amount_micro: 50000000,
  cost_micro_cny: 50000000, note: '示例：手动登记',
});

check('预算已花金额 = 已结算流水 + 在途预留（运行账本 20000 micro-CNY）', () => {
  const spent = one(
    `SELECT (SELECT COALESCE(SUM(cost_micro_cny),0) FROM api_usage_logs WHERE period_id = ? AND voided_at IS NULL)
          + (SELECT COALESCE(SUM(reserved_micro_cny),0) FROM budget_reservations WHERE period_id = ? AND expires_at > ?) AS spent`,
    'bp_rt_2026_11', 'bp_rt_2026_11', T
  ).spent;
  assert.equal(spent, 1616 + 18384);
});

check('开发账本已花金额含手动登记（50000000 micro-CNY）', () => {
  const spent = one(
    `SELECT COALESCE(SUM(cost_micro_cny),0) AS spent FROM api_usage_logs WHERE period_id = ? AND voided_at IS NULL`,
    'bp_dev_once'
  ).spent;
  assert.equal(spent, 50000000);
});

check('外键完整性（foreign_key_check 无违规）', () => {
  assert.equal(all('PRAGMA foreign_key_check').length, 0);
});

// ---- 约束：必须被拒绝的非法数据 ----
mustFail('重复消息序号', () => insert('messages', {
  id: 'msg_dup', conversation_id: 'conv_1', seq: 1, role: 'user', content: 'x', status: 'done', created_at: T, updated_at: T,
}));
mustFail('用户消息不能是 streaming 状态', () => insert('messages', {
  id: 'msg_bad_status', conversation_id: 'conv_1', seq: 3, role: 'user', content: 'x', status: 'streaming', created_at: T, updated_at: T,
}));
mustFail('App 流水不能标记为 manual 用量来源', () => insert('api_usage_logs', {
  id: 'use_bad1', created_at: T, period_id: 'bp_rt_2026_11', ledger: 'runtime', entry_source: 'app',
  request_status: 'success', usage_source: 'manual', provider_name: 'x', model_name: 'x', api_model_id: 'x',
  original_currency: 'CNY', cost_micro_cny: 1,
}));
mustFail('App 流水不能被作废（voided_at 仅限手动登记）', () => insert('api_usage_logs', {
  id: 'use_bad2', created_at: T, period_id: 'bp_rt_2026_11', ledger: 'runtime', entry_source: 'app',
  request_status: 'success', usage_source: 'provider', provider_name: 'x', model_name: 'x', api_model_id: 'x',
  original_currency: 'CNY', cost_micro_cny: 1, voided_at: T,
}));
mustFail('缓存命中 token 不能大于输入 token', () => insert('api_usage_logs', {
  id: 'use_bad3', created_at: T, period_id: 'bp_rt_2026_11', ledger: 'runtime', entry_source: 'app',
  request_status: 'success', usage_source: 'provider', provider_name: 'x', model_name: 'x', api_model_id: 'x',
  input_tokens: 10, cached_input_tokens: 20, original_currency: 'CNY', cost_micro_cny: 1,
}));
mustFail('USD 流水必须带汇率快照', () => insert('api_usage_logs', {
  id: 'use_bad4', created_at: T, period_id: 'bp_rt_2026_11', ledger: 'runtime', entry_source: 'app',
  request_status: 'success', usage_source: 'provider', provider_name: 'x', model_name: 'x', api_model_id: 'x',
  original_currency: 'USD', cost_micro_cny: 1,
}));
mustFail('运行账本周期键格式错误（应为 YYYY-MM）', () => insert('budget_periods', {
  id: 'bp_bad', ledger: 'runtime', period_key: '2026/11', period_start_at: 1, total_micro_cny: 1, created_at: T, updated_at: T,
}));
mustFail('运行账本月份 2026-00 被拒绝', () => insert('budget_periods', {
  id: 'bp_bad_00', ledger: 'runtime', period_key: '2026-00', period_start_at: 1, total_micro_cny: 1, created_at: T, updated_at: T,
}));
mustFail('运行账本月份 2026-13 被拒绝', () => insert('budget_periods', {
  id: 'bp_bad_13', ledger: 'runtime', period_key: '2026-13', period_start_at: 1, total_micro_cny: 1, created_at: T, updated_at: T,
}));
mustFail('运行账本月份 2026-19 被拒绝', () => insert('budget_periods', {
  id: 'bp_bad_19', ledger: 'runtime', period_key: '2026-19', period_start_at: 1, total_micro_cny: 1, created_at: T, updated_at: T,
}));
mustFail('服务商 base_url 协议非法', () => insert('providers', {
  id: 'prov_bad', name: 'bad', vendor_preset: 'custom', base_url: 'ftp://x', created_at: T, updated_at: T,
}));
mustFail('服务商 peak_schedule_json 非合法 JSON', () => insert('providers', {
  id: 'prov_bad2', name: 'bad2', vendor_preset: 'custom', base_url: 'https://x.example', peak_schedule_json: '{bad',
  created_at: T, updated_at: T,
}));
mustFail('模型 api_model_id 不能为空', () => insert('models', {
  id: 'mdl_bad', provider_id: 'prov_ds', api_model_id: '  ', display_name: 'x', created_at: T, updated_at: T,
}));
mustFail('记忆重要性超出 1..5', () => insert('memories', {
  rid: 900, id: 'mem_bad', memory_type: 'fact', content: '测试', normalized_key: 'ceshi', importance: 6,
  origin: 'manual', created_at: T, updated_at: T,
}));
mustFail('预留过期时间早于创建时间', () => insert('budget_reservations', {
  id: 'rsv_bad', period_id: 'bp_rt_2026_11', ledger: 'runtime', provider_name: 'x', model_name: 'x', api_model_id: 'x',
  time_band: 'all_day', price_currency: 'CNY', input_price_per_mtok: 1, cache_hit_price_per_mtok: 1, output_price_per_mtok: 1,
  reserved_micro_cny: 1, input_tokens_estimated: 1, max_output_tokens: 1, created_at: T, expires_at: T - 1,
}));
mustFail('删除被流水引用的预算周期（RESTRICT）', () => db.prepare("DELETE FROM budget_periods WHERE id='bp_rt_2026_11'").run());

// ---- 记忆与 FTS5 ----
insert('memories', {
  rid: 1, id: 'mem_1', memory_type: 'fact', content: '我的记忆库放在本地数据库里',
  normalized_key: '我的记忆库放在本地数据库里', origin: 'manual', created_at: T, updated_at: T,
});
insert('memories', {
  rid: 2, id: 'mem_2', memory_type: 'profile', content: '我住在北京', normalized_key: '我住在北京',
  slot_key: 'profile.city', origin: 'rule', created_at: T, updated_at: T,
});

check('FTS5 trigram：3 个字以上的中文子串可检索', () => {
  assert.deepEqual(all(`SELECT rowid AS rid FROM memories_fts WHERE memories_fts MATCH '"记忆库"'`).map((r) => r.rid), [1]);
});

check('FTS5 trigram：2 个字的查询检索为空（应改用 LIKE 兜底）', () => {
  assert.equal(all(`SELECT rowid AS rid FROM memories_fts WHERE memories_fts MATCH '"记忆"'`).length, 0);
  assert.equal(all(`SELECT rid FROM memories WHERE content LIKE '%记忆%'`).length, 1);
});

check('FTS5 更新触发器：修改内容后索引同步', () => {
  db.prepare("UPDATE memories SET content='我的备份文件放在本地', updated_at=? WHERE rid=1").run(T + 1);
  assert.equal(all(`SELECT rowid AS rid FROM memories_fts WHERE memories_fts MATCH '"记忆库"'`).length, 0);
  assert.deepEqual(all(`SELECT rowid AS rid FROM memories_fts WHERE memories_fts MATCH '"备份文件"'`).map((r) => r.rid), [1]);
});

check('FTS5 删除触发器：删除记忆后索引同步', () => {
  db.prepare('DELETE FROM memories WHERE rid=1').run();
  assert.equal(all(`SELECT rowid AS rid FROM memories_fts WHERE memories_fts MATCH '"备份文件"'`).length, 0);
});

check('FTS5 完整性检查通过', () => {
  db.prepare("INSERT INTO memories_fts(memories_fts) VALUES('integrity-check')").run();
});

mustFail('同一槽位（profile.city）不能存在两条记忆', () => insert('memories', {
  rid: 3, id: 'mem_3', memory_type: 'profile', content: '我住在上海', normalized_key: '我住在上海',
  slot_key: 'profile.city', origin: 'rule', created_at: T, updated_at: T,
}));

// ---- 备份导出（VACUUM INTO 可在打开的连接上生成一致性副本） ----
check('VACUUM INTO 生成的副本可重新打开且数据一致', () => {
  const file = join(tmpdir(), `jarvis-verify-${process.pid}.db`);
  if (existsSync(file)) rmSync(file);
  db.exec(`VACUUM INTO '${file.replace(/'/g, "''")}'`);
  assert.ok(statSync(file).size > 0);
  const copy = new DatabaseSync(file);
  try {
    assert.equal(copy.prepare('PRAGMA user_version').get().user_version, 1);
    assert.equal(copy.prepare('SELECT COUNT(*) AS n FROM api_usage_logs').get().n, 2);
  } finally {
    copy.close();
    rmSync(file);
  }
});

// ---- 删除策略：流水必须保留（账本不随会话/服务商删除而消失） ----
check('删除会话：级联删除消息，流水保留且关联字段置空', () => {
  const before = one('SELECT COUNT(*) AS n FROM api_usage_logs').n;
  db.prepare("DELETE FROM conversations WHERE id='conv_1'").run();
  assert.equal(one('SELECT COUNT(*) AS n FROM api_usage_logs').n, before);
  assert.equal(one("SELECT conversation_id, message_id FROM api_usage_logs WHERE id='use_1'").conversation_id, null);
  assert.equal(one("SELECT COUNT(*) AS n FROM messages WHERE conversation_id='conv_1'").n, 0);
});

check('删除服务商：级联删除模型与价格，流水保留服务商名称快照', () => {
  db.prepare("DELETE FROM providers WHERE id='prov_ds'").run();
  assert.equal(one("SELECT COUNT(*) AS n FROM model_prices").n, 0);
  const row = one("SELECT provider_id, provider_name FROM api_usage_logs WHERE id='use_1'");
  assert.equal(row.provider_id, null);
  assert.equal(row.provider_name, 'DeepSeek');
});

check('数据库完整性（integrity_check = ok）', () => {
  assert.equal(one('PRAGMA integrity_check').integrity_check, 'ok');
});

console.log(`\n全部通过：${passCount} 项`);
