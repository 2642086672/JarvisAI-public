const { afterEach, describe, expect, it } = require('@jest/globals');
const { mkdtempSync, rmSync } = require('node:fs');
const { tmpdir } = require('node:os');
const path = require('node:path');
const {
  CURRENT_SCHEMA_VERSION,
  migrate,
} = require('@/services/database/migrate');
const {
  V001_INIT_SQL,
} = require('@/services/database/migrations/v001Init');
const {
  V002_ADD_MOCK_FLAG_SQL,
} = require('@/services/database/migrations/v002AddMockFlag');
const {
  V003_PROVIDER_RUNTIME_SQL,
} = require('@/services/database/migrations/v003ProviderRuntime');
const {
  V004_PROVIDER_SERVICE_TYPE_SQL,
} = require('@/services/database/migrations/v004ProviderServiceType');
const {
  V005_MODEL_METADATA_SQL,
} = require('@/services/database/migrations/v005ModelMetadata');
const {
  V006_PERSONA_SQL,
} = require('@/services/database/migrations/v006Persona');
const {
  V007_CONVERSATION_PROJECT_COLUMNS,
  V007_CONVERSATION_PROJECT_SQL,
  v007AddColumnSql,
} = require('@/services/database/migrations/v007ConversationProject');
const {
  SqliteChatRepository,
} = require('@/services/repositories/sqliteChatRepository');
const { NodeSqlDb } = require('./nodeSqlDb');

const temporaryDirectories = [];
const openDatabases = [];

function createTempDb() {
  const directory = mkdtempSync(path.join(tmpdir(), 'jarvis-project-'));
  temporaryDirectories.push(directory);
  const db = new NodeSqlDb(path.join(directory, 'jarvisai.db'));
  openDatabases.push(db);
  return db;
}

async function createV006Db() {
  const db = createTempDb();
  await db.execAsync(V001_INIT_SQL);
  await db.execAsync(V002_ADD_MOCK_FLAG_SQL);
  await db.execAsync(V003_PROVIDER_RUNTIME_SQL);
  await db.execAsync(V004_PROVIDER_SERVICE_TYPE_SQL);
  await db.execAsync(V005_MODEL_METADATA_SQL);
  await db.execAsync(V006_PERSONA_SQL);
  return db;
}

function conversation(overrides = {}) {
  return {
    id: 'conversation-1',
    title: '项目会话',
    modelId: null,
    createdAt: 1000,
    updatedAt: 1000,
    lastMessageAt: null,
    ...overrides,
  };
}

async function columnNames(db, table) {
  const rows = await db.getAllAsync(`PRAGMA table_info(${table})`);
  return rows.map((row) => row.name);
}

afterEach(async () => {
  // 先关闭句柄：SQLite 的 WAL 文件未释放时 Windows 上删目录会 EPERM。
  for (const db of openDatabases.splice(0)) {
    await db.closeAsync();
  }
  for (const directory of temporaryDirectories.splice(0)) {
    rmSync(directory, { force: true, recursive: true });
  }
});

describe('v007 conversations project binding migration', () => {
  it('upgrades a v006 database with both nullable columns and user_version 8', async () => {
    const db = await createV006Db();
    expect(await db.getFirstAsync('PRAGMA user_version')).toEqual({
      user_version: 6,
    });

    const version = await migrate(db);
    expect(version).toBe(CURRENT_SCHEMA_VERSION);
    // v007 加了项目绑定列，v008 追加了统一记忆表（V2-UNIFIED 模块 A）。
    expect(version).toBe(8);
    expect(await db.getFirstAsync('PRAGMA user_version')).toEqual({
      user_version: 8,
    });

    const columns = await columnNames(db, 'conversations');
    expect(columns).toContain('project_id');
    expect(columns).toContain('project_name');
  });

  it('is idempotent and only adds the missing column in a half-written database', async () => {
    const db = await createV006Db();
    // 中间态：project_id 已存在，project_name 缺失，版本号仍停在 6。
    await db.execAsync(v007AddColumnSql('project_id'));
    await db.execAsync('PRAGMA user_version = 6;');

    const version = await migrate(db);
    expect(version).toBe(8);

    const columns = await columnNames(db, 'conversations');
    expect(columns).toContain('project_id');
    expect(columns).toContain('project_name');

    // 再次执行不得重复 ALTER（否则会因 duplicate column 报错）。
    await expect(migrate(db)).resolves.toBe(8);
  });

  it('exposes the documented column list and full SQL script', () => {
    expect(V007_CONVERSATION_PROJECT_COLUMNS).toEqual([
      'project_id',
      'project_name',
    ]);
    expect(V007_CONVERSATION_PROJECT_SQL).toContain(
      'ADD COLUMN project_id TEXT NULL',
    );
    expect(V007_CONVERSATION_PROJECT_SQL).toContain(
      'ADD COLUMN project_name TEXT NULL',
    );
    expect(V007_CONVERSATION_PROJECT_SQL).toContain('PRAGMA user_version = 7');
  });
});

describe('SqliteChatRepository conversation project binding', () => {
  it('persists projectId / projectName on insert and reads them back', async () => {
    const db = createTempDb();
    await migrate(db);
    const repository = new SqliteChatRepository(db);

    await repository.insertConversation(
      conversation({ projectId: 'proj-1', projectName: 'Jarvis AI' }),
    );

    const loaded = await repository.getConversation('conversation-1');
    expect(loaded?.projectId).toBe('proj-1');
    expect(loaded?.projectName).toBe('Jarvis AI');
  });

  it('normalizes null and empty string to an unbound conversation', async () => {
    const db = createTempDb();
    await migrate(db);
    const repository = new SqliteChatRepository(db);

    await repository.insertConversation(conversation());
    await repository.insertConversation(
      conversation({
        id: 'conversation-2',
        projectId: '',
        projectName: '   ',
      }),
    );

    const list = await repository.listConversations();
    const first = list.find((item) => item.id === 'conversation-1');
    const second = list.find((item) => item.id === 'conversation-2');
    expect(first?.projectId).toBeNull();
    expect(first?.projectName).toBeNull();
    expect(second?.projectId).toBeNull();
    expect(second?.projectName).toBeNull();
  });

  it('switches and clears the binding through updateConversation', async () => {
    const db = createTempDb();
    await migrate(db);
    const repository = new SqliteChatRepository(db);

    await repository.insertConversation(
      conversation({ projectId: 'proj-1', projectName: 'Jarvis AI' }),
    );

    await repository.updateConversation(
      conversation({ projectId: 'proj-2', projectName: 'MCE' }),
    );
    let loaded = await repository.getConversation('conversation-1');
    expect(loaded?.projectId).toBe('proj-2');
    expect(loaded?.projectName).toBe('MCE');

    // 解绑 = 切回通用模式。
    await repository.updateConversation(conversation());
    loaded = await repository.getConversation('conversation-1');
    expect(loaded?.projectId).toBeNull();
    expect(loaded?.projectName).toBeNull();
  });

  it('keeps the binding when a message is appended to the conversation', async () => {
    const db = createTempDb();
    await migrate(db);
    const repository = new SqliteChatRepository(db);

    const bound = conversation({ projectId: 'proj-1', projectName: 'Jarvis AI' });
    await repository.insertConversation(bound);
    await repository.appendMessageAndUpdateConversation(
      {
        id: 'message-1',
        conversationId: 'conversation-1',
        role: 'user',
        content: '你好',
        status: 'done',
        isMock: false,
        createdAt: 1001,
        updatedAt: 1001,
      },
      { ...bound, lastMessageAt: 1001, updatedAt: 1001 },
    );

    const loaded = await repository.getConversation('conversation-1');
    expect(loaded?.projectId).toBe('proj-1');
    expect(loaded?.projectName).toBe('Jarvis AI');
  });
});
