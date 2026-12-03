const { afterEach, beforeEach, describe, expect, it } = require('@jest/globals');
const { mkdtempSync, rmSync } = require('node:fs');
const { tmpdir } = require('node:os');
const path = require('node:path');
const { migrate } = require('@/services/database/migrate');
const {
  SqliteProviderRepository,
} = require('@/services/repositories/sqliteProviderRepository');
const {
  setProviderRepository,
} = require('@/services/repositories/providerRepositoryProvider');
const {
  JmeTokenStore,
  SecureKeyStore,
  setSecureKeyStore,
} = require('@/services/security/apiKeyStore');
const { NodeSqlDb } = require('./nodeSqlDb');

let directory;
let databasePath;
let db;
let repository;
let keyBackend;

beforeEach(async () => {
  directory = mkdtempSync(path.join(tmpdir(), 'jarvis-jme-settings-'));
  databasePath = path.join(directory, 'jarvisai.db');
  db = new NodeSqlDb(databasePath);
  await migrate(db);
  repository = new SqliteProviderRepository(db);
  setProviderRepository(repository);
  keyBackend = {
    storage: new Map(),
    async getItemAsync(key) {
      return keyBackend.storage.get(key) ?? null;
    },
    async setItemAsync(key, value) {
      keyBackend.storage.set(key, value);
    },
    async deleteItemAsync(key) {
      keyBackend.storage.delete(key);
    },
  };
  setSecureKeyStore(new SecureKeyStore(keyBackend));
});

afterEach(async () => {
  setProviderRepository(null);
  await db.closeAsync();
  rmSync(directory, { recursive: true, force: true });
});

describe('JME settings persistence', () => {
  it('未配置时返回默认值', async () => {
    const settings = await repository.getJmeSettings();
    expect(settings.enabled).toBe(false);
    expect(settings.baseUrl).toBe('http://127.0.0.1:8777');
    expect(settings.extractionMode).toBe('local');
  });

  it('保存并读取完整设置', async () => {
    await repository.setJmeSettings({
      enabled: true,
      memorySearchEnabled: true,
      autoExtractionEnabled: true,
      baseUrl: 'http://192.168.1.20:8777',
      timeoutMs: 5000,
      maxResults: 8,
      maxContextChars: 3000,
      extractionMode: 'auto',
      minExtractLength: 30,
    });
    const settings = await repository.getJmeSettings();
    expect(settings.enabled).toBe(true);
    expect(settings.baseUrl).toBe('http://192.168.1.20:8777');
    expect(settings.maxResults).toBe(8);
    expect(settings.extractionMode).toBe('auto');
  });

  it('非法 JSON 回退默认值，非法字段被收敛', async () => {
    await repository.setJmeSettings({
      enabled: true,
      memorySearchEnabled: true,
      autoExtractionEnabled: false,
      baseUrl: 'http://127.0.0.1:8777',
      timeoutMs: 10,
      maxResults: 999,
      maxContextChars: 1,
      extractionMode: 'bogus',
      minExtractLength: -5,
    });
    const settings = await repository.getJmeSettings();
    expect(settings.timeoutMs).toBeGreaterThanOrEqual(500);
    expect(settings.maxResults).toBeLessThanOrEqual(20);
    expect(settings.maxContextChars).toBeGreaterThanOrEqual(200);
    expect(settings.extractionMode).toBe('local');
    expect(settings.minExtractLength).toBe(0);
  });

  it('设置 JSON 中不包含 JME Token', async () => {
    const tokenStore = new JmeTokenStore(keyBackend);
    await tokenStore.saveJmeToken('jme-secret-token-value');
    await repository.setJmeSettings({
      enabled: true,
      memorySearchEnabled: true,
      autoExtractionEnabled: true,
      baseUrl: 'http://127.0.0.1:8777',
      timeoutMs: 8000,
      maxResults: 6,
      maxContextChars: 2400,
      extractionMode: 'local',
      minExtractLength: 20,
    });
    const row = await db.getFirstAsync(
      'SELECT setting_value FROM app_settings WHERE setting_key = ?',
      ['jme.settings'],
    );
    expect(row.setting_value).not.toContain('jme-secret-token-value');
    expect(await tokenStore.readJmeToken()).toBe('jme-secret-token-value');
  });

  it('Token 删除后可重新写入', async () => {
    const tokenStore = new JmeTokenStore(keyBackend);
    await tokenStore.saveJmeToken('first');
    await tokenStore.deleteJmeToken();
    expect(await tokenStore.readJmeToken()).toBeNull();
    await tokenStore.saveJmeToken('second');
    expect(await tokenStore.readJmeToken()).toBe('second');
  });
});
