const { afterEach, describe, expect, it } = require('@jest/globals');
const { mkdtempSync, rmSync } = require('node:fs');
const { tmpdir } = require('node:os');
const path = require('node:path');
const { CURRENT_SCHEMA_VERSION, migrate } = require('@/services/database/migrate');
const { V001_INIT_SQL } = require('@/services/database/migrations/v001Init');
const { V002_ADD_MOCK_FLAG_SQL } = require('@/services/database/migrations/v002AddMockFlag');
const { V003_PROVIDER_RUNTIME_SQL } = require('@/services/database/migrations/v003ProviderRuntime');
const { V004_PROVIDER_SERVICE_TYPE_SQL } = require('@/services/database/migrations/v004ProviderServiceType');
const { V005_MODEL_METADATA_SQL } = require('@/services/database/migrations/v005ModelMetadata');
const { V006_PERSONA_SQL } = require('@/services/database/migrations/v006Persona');
const {
  v007AddColumnSql,
} = require('@/services/database/migrations/v007ConversationProject');
const {
  V008_REQUIRED_TABLES,
  V008_UNIFIED_MEMORY_SQL,
} = require('@/services/database/migrations/v008UnifiedMemory');
const { NodeSqlDb } = require('./nodeSqlDb');

/**
 * V2-UNIFIED 模块 A：schema v8（统一记忆 + 待同步队列）。
 *
 * 守的红线是「v8 只增量」：把旧库升级过来，旧表、旧数据一行都不能动；
 * 以及「重复执行安全」：迁移可能因为断电重启而重跑。
 */

const temporaryDirectories = [];
const openDatabases = [];

function createTempDb() {
  const directory = mkdtempSync(path.join(tmpdir(), 'jarvis-v8-'));
  temporaryDirectories.push(directory);
  const db = new NodeSqlDb(path.join(directory, 'jarvisai.db'));
  openDatabases.push(db);
  return db;
}

async function createV007Db() {
  const db = createTempDb();
  await db.execAsync('PRAGMA foreign_keys = OFF; PRAGMA busy_timeout = 5000;');
  await db.execAsync(V001_INIT_SQL);
  await db.execAsync(V002_ADD_MOCK_FLAG_SQL);
  await db.execAsync(V003_PROVIDER_RUNTIME_SQL);
  await db.execAsync(V004_PROVIDER_SERVICE_TYPE_SQL);
  await db.execAsync(V005_MODEL_METADATA_SQL);
  await db.execAsync(V006_PERSONA_SQL);
  // 手工补上 v007 的两列，模拟一个已升级到 v7 的真实旧库。
  await db.execAsync(v007AddColumnSql('project_id'));
  await db.execAsync(v007AddColumnSql('project_name'));
  await db.execAsync('PRAGMA user_version = 7;');
  await db.execAsync('PRAGMA foreign_keys = ON;');
  return db;
}

async function tableNames(db) {
  const rows = await db.getAllAsync("SELECT name FROM sqlite_master WHERE type = 'table'");
  return rows.map((row) => row.name);
}

afterEach(async () => {
  for (const db of openDatabases.splice(0)) {
    await db.closeAsync().catch(() => undefined);
  }
  for (const directory of temporaryDirectories.splice(0)) {
    rmSync(directory, { force: true, recursive: true });
  }
});

describe('v008 unified memory migration', () => {
  it('is the current schema version', () => {
    expect(CURRENT_SCHEMA_VERSION).toBe(8);
  });

  it('upgrades v7 to v8 without touching existing data', async () => {
    const db = await createV007Db();
    // 升级前写入一行用户数据，升级后必须原样存在。
    await db.runAsync(
      `INSERT INTO conversations (id, title, ledger, memory_mode, is_archived,
         created_at, updated_at)
       VALUES ('c1', '旧会话', 'runtime', 'normal', 0, 1, 1)`,
    );

    const version = await migrate(db);
    expect(version).toBe(8);
    expect(await db.getFirstAsync('PRAGMA user_version')).toEqual({ user_version: 8 });

    const row = await db.getFirstAsync('SELECT id, title, project_id FROM conversations');
    expect(row).toEqual({ id: 'c1', title: '旧会话', project_id: null });

    const names = await tableNames(db);
    for (const table of V008_REQUIRED_TABLES) {
      expect(names).toContain(table);
    }
  });

  it('creates a fresh v8 database from version 0', async () => {
    const db = createTempDb();
    await migrate(db);
    const names = await tableNames(db);
    expect(names).toContain('jme_memories');
    expect(names).toContain('jme_pending_sync');
    expect(names).toContain('conversations');
  });

  it('is idempotent when re-run', async () => {
    const db = createTempDb();
    await expect(migrate(db)).resolves.toBe(8);
    await expect(migrate(db)).resolves.toBe(8);
  });

  it('repairs a database whose v8 tables were dropped while the version stayed 8', async () => {
    const db = createTempDb();
    await migrate(db);
    await db.execAsync('DROP TABLE jme_pending_sync;');
    await db.execAsync('DROP TABLE jme_memories;');
    expect(await tableNames(db)).not.toContain('jme_memories');

    // 版本号没有回退，但探测到缺表就必须补建 —— 否则 provider 一写就崩。
    await expect(migrate(db)).resolves.toBe(8);
    expect(await tableNames(db)).toContain('jme_memories');
  });

  it('enforces the closed memory_type and status sets at the SQL layer', async () => {
    const db = createTempDb();
    await migrate(db);
    const insert = (type, status) =>
      db.runAsync(
        `INSERT INTO jme_memories
           (id, content, memory_type, status, created_at, updated_at)
         VALUES (?, 'x', ?, ?, '2026-01-01T00:00:00Z', '2026-01-01T00:00:00Z')`,
        [`id-${type}-${status}`, type, status],
      );

    await insert('SEMANTIC', 'ACTIVE');
    await expect(insert('NOT_A_TYPE', 'ACTIVE')).rejects.toThrow();
    await expect(insert('SEMANTIC', 'NOT_A_STATUS')).rejects.toThrow();
  });

  it('rejects empty content and out-of-range importance', async () => {
    const db = createTempDb();
    await migrate(db);
    const base = `INSERT INTO jme_memories
        (id, content, importance, created_at, updated_at)
      VALUES (?, ?, ?, '2026-01-01T00:00:00Z', '2026-01-01T00:00:00Z')`;

    await expect(db.runAsync(base, ['a', '   ', 5])).rejects.toThrow();
    await expect(db.runAsync(base, ['b', 'ok', 11])).rejects.toThrow();
    await expect(db.runAsync(base, ['c', 'ok', 5])).resolves.toBeDefined();
  });

  it('keeps one pending row per memory id', async () => {
    const db = createTempDb();
    await migrate(db);
    await db.runAsync(
      `INSERT INTO jme_pending_sync (memory_id, operation, updated_at)
       VALUES ('m1', 'upsert', '2026-01-01T00:00:00Z')`,
    );
    await expect(
      db.runAsync(
        `INSERT INTO jme_pending_sync (memory_id, operation, updated_at)
         VALUES ('m1', 'delete', '2026-01-02T00:00:00Z')`,
      ),
    ).rejects.toThrow();
  });
});

describe('V008_UNIFIED_MEMORY_SQL shape', () => {
  it('is additive only — no ALTER or DROP of existing tables', () => {
    const sql = V008_UNIFIED_MEMORY_SQL.toUpperCase();
    expect(sql).not.toContain('ALTER TABLE');
    expect(sql).not.toContain('DROP ');
    // 允许 CREATE TABLE IF NOT EXISTS / CREATE INDEX IF NOT EXISTS，且必须全部带 IF NOT EXISTS。
    const creates = sql.match(/CREATE\s+(?:TABLE|INDEX)\s+[^;]*/g) ?? [];
    expect(creates.length).toBeGreaterThan(0);
    for (const statement of creates) {
      expect(statement).toContain('IF NOT EXISTS');
    }
  });

  it('declares schema version 8', () => {
    expect(V008_UNIFIED_MEMORY_SQL).toContain('PRAGMA user_version = 8');
  });
});
