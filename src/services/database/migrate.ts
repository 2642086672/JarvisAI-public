import type { SqlDb } from './sqlDb';
import { V001_INIT_SQL } from './migrations/v001Init';
import { V002_ADD_MOCK_FLAG_SQL } from './migrations/v002AddMockFlag';
import { V003_PROVIDER_RUNTIME_SQL } from './migrations/v003ProviderRuntime';
import { V004_PROVIDER_SERVICE_TYPE_SQL } from './migrations/v004ProviderServiceType';
import { V005_MODEL_METADATA_SQL } from './migrations/v005ModelMetadata';
import { V006_PERSONA_SQL } from './migrations/v006Persona';
import {
  V007_CONVERSATION_PROJECT_COLUMNS,
  v007AddColumnSql,
} from './migrations/v007ConversationProject';
import { V008_REQUIRED_TABLES, V008_UNIFIED_MEMORY_SQL } from './migrations/v008UnifiedMemory';

export const CURRENT_SCHEMA_VERSION = 8;

const REQUIRED_TABLES = [
  'conversations',
  'messages',
  'providers',
  'models',
  'api_usage_logs',
  'personas',
  'jme_memories',
  'jme_pending_sync',
] as const;

export class DatabaseMigrationError extends Error {
  constructor(
    message: string,
    readonly code: 'VERSION_TOO_NEW' | 'MIGRATION_FAILED' | 'SCHEMA_INCOMPLETE',
  ) {
    super(message);
    this.name = 'DatabaseMigrationError';
  }
}

async function readUserVersion(db: SqlDb): Promise<number> {
  const row = await db.getFirstAsync<{ user_version: number }>(
    'PRAGMA user_version',
  );
  return Number(row?.user_version ?? 0);
}

/**
 * v007：conversations 项目绑定列。
 *
 * 先读 PRAGMA table_info，只对缺失的列逐列执行 ALTER：SQLite 不支持
 * `ADD COLUMN IF NOT EXISTS`，而“版本号落后但列已存在”的中间态必须安全。
 * 逐列而非整段执行，保证“只缺其中一列”时也不会因重复 ALTER 报错。
 */
async function applyConversationProjectStep(db: SqlDb): Promise<void> {
  const columns = await db.getAllAsync<{ name: string }>(
    'PRAGMA table_info(conversations)',
  );
  const existing = new Set(columns.map((column) => column.name));
  const missing = V007_CONVERSATION_PROJECT_COLUMNS.filter(
    (column) => !existing.has(column),
  );
  for (const column of missing) {
    await db.execAsync(v007AddColumnSql(column));
  }
}

async function verifyRequiredTables(db: SqlDb): Promise<void> {
  const rows = await db.getAllAsync<{ name: string }>(
    'SELECT name FROM sqlite_master WHERE type = \'table\'',
  );
  const names = new Set(rows.map((row) => row.name));
  const missing = REQUIRED_TABLES.filter((table) => !names.has(table));
  if (missing.length > 0) {
    throw new DatabaseMigrationError(
      `Database schema is missing required tables: ${missing.join(', ')}.`,
      'SCHEMA_INCOMPLETE',
    );
  }
}

/**
 * Applies pending schema migrations stepwise and verifies the persisted
 * schema version. Pending steps run inside a single transaction so a failed
 * run leaves no partially-created schema.
 *
 * Foreign keys stay OFF during migration: the v3 step rebuilds the providers
 * table, and SQLite resolves legacy references against the old table while
 * it is dropped. Enforcement is restored only after `foreign_key_check`
 * reports zero violations.
 */
export async function migrate(db: SqlDb): Promise<number> {
  await db.execAsync(
    'PRAGMA foreign_keys = OFF; PRAGMA busy_timeout = 5000;',
  );
  try {
    await db.execAsync('PRAGMA journal_mode = WAL;');
  } catch {
    // In-memory databases may not support WAL. Foreign keys are the hard
    // requirement for this migration; the app adapter will normally use WAL.
  }

  const currentVersion = await readUserVersion(db);
  if (currentVersion > CURRENT_SCHEMA_VERSION) {
    throw new DatabaseMigrationError(
      `Database schema ${currentVersion} is newer than supported version ${CURRENT_SCHEMA_VERSION}.`,
      'VERSION_TOO_NEW',
    );
  }

  const pendingSteps: string[] = [];
  if (currentVersion === 0) {
    pendingSteps.push(
      V001_INIT_SQL,
      V002_ADD_MOCK_FLAG_SQL,
      V003_PROVIDER_RUNTIME_SQL,
      V004_PROVIDER_SERVICE_TYPE_SQL,
      V005_MODEL_METADATA_SQL,
      V006_PERSONA_SQL,
    );
  } else if (currentVersion === 1) {
    pendingSteps.push(
      V002_ADD_MOCK_FLAG_SQL,
      V003_PROVIDER_RUNTIME_SQL,
      V004_PROVIDER_SERVICE_TYPE_SQL,
      V005_MODEL_METADATA_SQL,
      V006_PERSONA_SQL,
    );
  } else if (currentVersion === 2) {
    pendingSteps.push(
      V003_PROVIDER_RUNTIME_SQL,
      V004_PROVIDER_SERVICE_TYPE_SQL,
      V005_MODEL_METADATA_SQL,
      V006_PERSONA_SQL,
    );
  } else if (currentVersion === 3) {
    pendingSteps.push(
      V004_PROVIDER_SERVICE_TYPE_SQL,
      V005_MODEL_METADATA_SQL,
      V006_PERSONA_SQL,
    );
  } else if (currentVersion === 4) {
    pendingSteps.push(V005_MODEL_METADATA_SQL, V006_PERSONA_SQL);
  } else if (currentVersion === 5) {
    pendingSteps.push(V006_PERSONA_SQL);
  }

  // v007 只加可空列。列检查本身幂等，因此在事务外先探测一次：
  // 既覆盖「user_version 落后」，也修复「版本号已到 7 但列缺失」的异常中间态。
  const existingColumns = (
    await db.getAllAsync<{ name: string }>('PRAGMA table_info(conversations)')
  ).map((column) => column.name);
  const needsConversationProjectStep =
    currentVersion < 7 ||
    V007_CONVERSATION_PROJECT_COLUMNS.some(
      (column) => !existingColumns.includes(column),
    );

  // v008 只 CREATE IF NOT EXISTS，因此同样先探测：
  // 「版本号已到 8 但表被手工删了」的库也能自愈，而无需降版本号。
  const existingTables = new Set(
    (
      await db.getAllAsync<{ name: string }>(
        "SELECT name FROM sqlite_master WHERE type = 'table'",
      )
    ).map((row) => row.name),
  );
  const needsUnifiedMemoryStep =
    currentVersion < 8 ||
    V008_REQUIRED_TABLES.some((table) => !existingTables.has(table));

  if (
    pendingSteps.length > 0 ||
    needsConversationProjectStep ||
    needsUnifiedMemoryStep
  ) {
    try {
      await db.withTransactionAsync(async () => {
        for (const sql of pendingSteps) {
          await db.execAsync(sql);
        }
        if (needsConversationProjectStep) {
          await applyConversationProjectStep(db);
        }
        if (needsUnifiedMemoryStep) {
          await db.execAsync(V008_UNIFIED_MEMORY_SQL);
        }
        await db.execAsync(
          `PRAGMA user_version = ${CURRENT_SCHEMA_VERSION};`,
        );
      });
    } catch (error) {
      const detail = error instanceof Error ? error.message : 'unknown error';
      throw new DatabaseMigrationError(
        `Database migration failed: ${detail}`,
        'MIGRATION_FAILED',
      );
    }
  }

  const versionAfterMigration = await readUserVersion(db);
  if (versionAfterMigration !== CURRENT_SCHEMA_VERSION) {
    throw new DatabaseMigrationError(
      `Database schema version is ${versionAfterMigration}, expected ${CURRENT_SCHEMA_VERSION}.`,
      'SCHEMA_INCOMPLETE',
    );
  }

  await verifyRequiredTables(db);

  const violations = await db.getAllAsync<Record<string, unknown>>(
    'PRAGMA foreign_key_check',
  );
  if (violations.length > 0) {
    throw new DatabaseMigrationError(
      'Foreign key violations detected after migration.',
      'SCHEMA_INCOMPLETE',
    );
  }

  await db.execAsync('PRAGMA foreign_keys = ON;');
  return versionAfterMigration;
}
