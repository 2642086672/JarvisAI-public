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
const { NodeSqlDb } = require('./nodeSqlDb');

let directory;
let databasePath;
let db;

beforeEach(async () => {
  directory = mkdtempSync(path.join(tmpdir(), 'jarvis-theme-pref-'));
  databasePath = path.join(directory, 'jarvisai.db');
  db = new NodeSqlDb(databasePath);
  await migrate(db);
});

afterEach(async () => {
  setProviderRepository(null);
  await db.closeAsync();
  rmSync(directory, { recursive: true, force: true });
});

describe('theme preference persistence (real SQLite, T03)', () => {
  it('returns null when no preference has been saved', async () => {
    const repository = new SqliteProviderRepository(db);
    expect(await repository.getThemePreference()).toBeNull();
  });

  it('keeps the saved value across a simulated restart', async () => {
    const first = new SqliteProviderRepository(db);
    await first.setThemePreference('dark');

    // 模拟重启：丢弃旧仓库实例，用同一数据库重新构造。
    const afterRestart = new SqliteProviderRepository(db);
    expect(await afterRestart.getThemePreference()).toBe('dark');
  });

  it('overwrites the previous choice on subsequent saves', async () => {
    const repository = new SqliteProviderRepository(db);
    await repository.setThemePreference('dark');
    await repository.setThemePreference('light');
    expect(await repository.getThemePreference()).toBe('light');
    await repository.setThemePreference('system');
    expect(await repository.getThemePreference()).toBe('system');
  });

  it('rejects writing an illegal preference value', async () => {
    const repository = new SqliteProviderRepository(db);
    await expect(repository.setThemePreference('neon')).rejects.toThrow();
    expect(await repository.getThemePreference()).toBeNull();
  });

  it('treats a corrupted stored value as unset', async () => {
    await db.runAsync(
      `INSERT INTO app_settings (setting_key, setting_value, value_type, updated_at)
       VALUES (?, ?, ?, ?)`,
      ['ui.theme_preference', 'neon', 'string', Date.now()],
    );
    const repository = new SqliteProviderRepository(db);
    expect(await repository.getThemePreference()).toBeNull();
  });

  it('does not disturb other settings rows', async () => {
    const repository = new SqliteProviderRepository(db);
    const beforeJme = await repository.getJmeSettings();
    await repository.setThemePreference('dark');
    const afterJme = await repository.getJmeSettings();
    expect(afterJme).toEqual(beforeJme);
  });
});
