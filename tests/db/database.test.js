const { afterEach, beforeEach, describe, expect, it } = require('@jest/globals');
const { mkdtempSync, rmSync } = require('node:fs');
const { tmpdir } = require('node:os');
const path = require('node:path');
const {
  DatabaseMigrationError,
  migrate,
  CURRENT_SCHEMA_VERSION,
} = require('@/services/database/migrate');
const {
  V001_INIT_SQL,
} = require('@/services/database/migrations/v001Init');
const {
  SqliteChatRepository,
} = require('@/services/repositories/sqliteChatRepository');
const { NodeSqlDb } = require('./nodeSqlDb');

const temporaryDirectories = [];

function createTempDb() {
  const directory = mkdtempSync(path.join(tmpdir(), 'jarvis-sqlite-'));
  temporaryDirectories.push(directory);
  const databasePath = path.join(directory, 'jarvisai.db');
  return { db: new NodeSqlDb(databasePath), databasePath };
}

function conversation(id, title, createdAt, updatedAt = createdAt) {
  return {
    id,
    title,
    // T1.6：会话记录所选模型；NULL = 跟随默认模型。
    modelId: null,
    createdAt,
    updatedAt,
    lastMessageAt: null,
  };
}

function message(overrides) {
  return {
    id: 'message-default',
    conversationId: 'conversation-default',
    role: 'user',
    content: 'message',
    status: 'done',
    isMock: false,
    createdAt: 1000,
    updatedAt: 1000,
    ...overrides,
  };
}

async function createRepository() {
  const { db } = createTempDb();
  await migrate(db);
  return { db, repository: new SqliteChatRepository(db) };
}

afterEach(() => {
  for (const directory of temporaryDirectories.splice(0)) {
    rmSync(directory, { force: true, recursive: true });
  }
});

describe('database migration', () => {
  it('initializes the current schema once, creates required tables, and is idempotent', async () => {
    const { db } = createTempDb();
    const version = await migrate(db);
    expect(version).toBe(CURRENT_SCHEMA_VERSION);

    const tables = await db.getAllAsync(
      "SELECT name FROM sqlite_master WHERE type = 'table' ORDER BY name",
    );
    const names = tables.map((row) => row.name);
    expect(names).toContain('conversations');
    expect(names).toContain('messages');
    expect(names).toContain('app_settings');

    const columns = await db.getAllAsync('PRAGMA table_info(messages)');
    expect(columns.map((column) => column.name)).toContain('is_mock');

    await migrate(db);
    const settings = await db.getFirstAsync(
      'SELECT COUNT(*) AS count FROM app_settings',
    );
    // v3 迁移新增 fx.usd_cny_source 与 provider.default_id 两行（17 + 2）。
    expect(settings.count).toBe(19);
    await db.closeAsync();
  });

  it('upgrades a v1 database to the current mock-flag schema', async () => {
    const { db } = createTempDb();
    await db.execAsync(V001_INIT_SQL);
    expect(await db.getFirstAsync('PRAGMA user_version')).toEqual({
      user_version: 1,
    });

    const version = await migrate(db);
    expect(version).toBe(CURRENT_SCHEMA_VERSION);
    const columns = await db.getAllAsync('PRAGMA table_info(messages)');
    expect(columns.map((column) => column.name)).toContain('is_mock');
    await db.closeAsync();
  });

  it('rejects a database whose schema version is newer than supported', async () => {
    const { db } = createTempDb();
    await db.execAsync('PRAGMA user_version = 99');
    await expect(migrate(db)).rejects.toBeInstanceOf(DatabaseMigrationError);
    await db.closeAsync();
  });

  it('keeps existing data when migrating a reopened database', async () => {
    const { db, databasePath } = createTempDb();
    await migrate(db);
    const repository = new SqliteChatRepository(db);
    await repository.insertConversation(
      conversation('conv-reopen', 'Reopen', 1000),
    );
    await db.closeAsync();

    const reopened = new NodeSqlDb(databasePath);
    await migrate(reopened);
    const reopenedRepository = new SqliteChatRepository(reopened);
    const conversations = await reopenedRepository.listConversations();
    expect(conversations).toHaveLength(1);
    expect(conversations[0].title).toBe('Reopen');
    await reopened.closeAsync();
  });
});

describe('SqliteChatRepository', () => {
  let db;
  let repository;

  beforeEach(async () => {
    ({ db, repository } = await createRepository());
  });

  afterEach(async () => {
    await db.closeAsync();
  });

  it('creates, lists, reads, updates, and deletes conversations', async () => {
    await repository.insertConversation(conversation('conv-a', 'First', 1000));
    await repository.insertConversation(conversation('conv-b', 'Second', 2000));

    const list = await repository.listConversations();
    expect(list.map((item) => item.id)).toEqual(['conv-b', 'conv-a']);
    expect(await repository.getConversation('conv-a')).toMatchObject({
      id: 'conv-a',
      title: 'First',
    });

    await repository.updateConversation({
      ...conversation('conv-a', 'Renamed', 1000, 3000),
      lastMessageAt: 3000,
    });
    expect(await repository.getConversation('conv-a')).toMatchObject({
      title: 'Renamed',
      lastMessageAt: 3000,
      updatedAt: 3000,
    });

    await repository.deleteConversation('conv-b');
    expect(await repository.getConversation('conv-b')).toBeNull();
    expect(await repository.listConversations()).toHaveLength(1);
  });

  it('stores user and assistant messages in insertion order', async () => {
    await repository.insertConversation(conversation('conv-msg', 'Messages', 1000));
    await repository.insertMessage(
      message({
        id: 'msg-user',
        conversationId: 'conv-msg',
        role: 'user',
        content: 'hello',
        createdAt: 1001,
        updatedAt: 1001,
      }),
    );
    await repository.insertMessage(
      message({
        id: 'msg-assistant',
        conversationId: 'conv-msg',
        role: 'assistant',
        content: 'world',
        isMock: true,
        createdAt: 1002,
        updatedAt: 1002,
      }),
    );

    const messages = await repository.listMessages('conv-msg');
    expect(messages.map((item) => item.role)).toEqual(['user', 'assistant']);
    expect(messages.map((item) => item.content)).toEqual(['hello', 'world']);
    expect(messages[1].isMock).toBe(true);
  });

  it('orders messages by creation time with sequence as the tie-breaker', async () => {
    await repository.insertConversation(conversation('conv-time', 'Time', 1000));
    await repository.insertMessage(
      message({
        id: 'late-message',
        conversationId: 'conv-time',
        content: 'late',
        createdAt: 3000,
        updatedAt: 3000,
      }),
    );
    await repository.insertMessage(
      message({
        id: 'early-message',
        conversationId: 'conv-time',
        content: 'early',
        createdAt: 2000,
        updatedAt: 2000,
      }),
    );

    const messages = await repository.listMessages('conv-time');
    expect(messages.map((item) => item.id)).toEqual([
      'early-message',
      'late-message',
    ]);
  });

  it('enforces the message foreign key and cascade deletion', async () => {
    await expect(
      repository.insertMessage(
        message({ id: 'orphan', conversationId: 'missing' }),
      ),
    ).rejects.toThrow();

    await repository.insertConversation(conversation('conv-cascade', 'Cascade', 1000));
    await repository.insertMessage(
      message({
        id: 'cascade-message',
        conversationId: 'conv-cascade',
        content: 'delete me',
      }),
    );
    await repository.deleteConversation('conv-cascade');
    expect(await repository.listMessages('conv-cascade')).toHaveLength(0);
  });

  it('rolls back a failed transaction', async () => {
    await expect(
      db.withTransactionAsync(async () => {
        await repository.insertConversation(
          conversation('conv-rollback', 'Rollback', 1000),
        );
        throw new Error('intentional rollback');
      }),
    ).rejects.toThrow('intentional rollback');

    expect(await repository.listConversations()).toHaveLength(0);
  });

  it('appends a message and updates conversation metadata atomically', async () => {
    await repository.insertConversation(conversation('conv-atomic', 'Atomic', 1000));
    await repository.appendMessageAndUpdateConversation(
      message({
        id: 'atomic-message',
        conversationId: 'conv-atomic',
        content: 'atomic content',
        createdAt: 2000,
        updatedAt: 2000,
      }),
      {
        ...conversation('conv-atomic', 'Updated title', 1000, 2000),
        lastMessageAt: 2000,
      },
    );

    const stored = await repository.getConversation('conv-atomic');
    expect(stored.title).toBe('Updated title');
    expect(stored.lastMessageAt).toBe(2000);
    expect(await repository.listMessages('conv-atomic')).toHaveLength(1);
  });

  it('truncates a target assistant message and all later messages', async () => {
    await repository.insertConversation(conversation('conv-truncate', 'Truncate', 1000));
    for (const item of [
      message({ id: 'm1', conversationId: 'conv-truncate', content: 'one' }),
      message({
        id: 'm2',
        conversationId: 'conv-truncate',
        role: 'assistant',
        content: 'two',
        isMock: true,
      }),
      message({ id: 'm3', conversationId: 'conv-truncate', content: 'three' }),
    ]) {
      await repository.insertMessage(item);
    }

    await repository.truncateMessagesFromAndUpdateConversation(
      'conv-truncate',
      'm2',
      conversation('conv-truncate', 'Truncated', 1000, 3000),
    );

    const remaining = await repository.listMessages('conv-truncate');
    expect(remaining.map((item) => item.id)).toEqual(['m1']);
    expect((await repository.getConversation('conv-truncate')).title).toBe(
      'Truncated',
    );
  });

  it('deletes a message and updates conversation metadata atomically', async () => {
    await repository.insertConversation(conversation('conv-delete-msg', 'Delete', 1000));
    await repository.insertMessage(
      message({
        id: 'delete-message',
        conversationId: 'conv-delete-msg',
        content: 'delete me',
      }),
    );

    await repository.deleteMessageAndUpdateConversation(
      'delete-message',
      conversation('conv-delete-msg', 'Delete', 1000, 4000),
    );
    expect(await repository.listMessages('conv-delete-msg')).toHaveLength(0);
    expect((await repository.getConversation('conv-delete-msg')).updatedAt).toBe(
      4000,
    );
  });

  it('loads a snapshot of conversations and messages', async () => {
    await repository.insertConversation(conversation('conv-snapshot', 'Snapshot', 1000));
    await repository.insertMessage(
      message({
        id: 'snapshot-message',
        conversationId: 'conv-snapshot',
        content: 'snapshot',
      }),
    );

    const snapshot = await repository.loadSnapshot();
    expect(snapshot.conversations).toHaveLength(1);
    expect(snapshot.messagesByConversation['conv-snapshot']).toHaveLength(1);
  });
});
