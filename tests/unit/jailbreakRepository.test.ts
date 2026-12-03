import { afterEach, beforeEach, describe, expect, it } from '@jest/globals';
import { migrate } from '@/services/database/migrate';
import {
  DEFAULT_JAILBREAK_PROFILE,
  JAILBREAK_SETTINGS_KEY,
  normalizeJailbreakProfile,
} from '@/services/ai/jailbreakSettings';
import { SqliteProviderRepository } from '@/services/repositories/sqliteProviderRepository';
import type { JailbreakProfile } from '@/types/jailbreak';
import { NodeSqlDb } from '../db/nodeSqlDb';

/**
 * JB-01：破甲配置的仓储持久化。
 *
 * 用真实 SQLite + v1 迁移跑，重点验证三件事：
 * 写进去的就是读回来的、缺数据/坏数据一律回落 off 且不抛错、
 * `stripToolRules` 不接受外部覆盖。
 */

let db: NodeSqlDb;
let repository: SqliteProviderRepository;

beforeEach(async () => {
  db = new NodeSqlDb(':memory:');
  await migrate(db);
  repository = new SqliteProviderRepository(db);
});

afterEach(async () => {
  await db.closeAsync();
});

/** 绕过仓储直接写 app_settings，用于构造「库里已有脏数据」的场景。 */
async function writeRawSetting(key: string, value: string): Promise<void> {
  await db.runAsync(
    `INSERT INTO app_settings (setting_key, setting_value, value_type, updated_at)
     VALUES (?, ?, 'json', ?)
     ON CONFLICT(setting_key) DO UPDATE
       SET setting_value = excluded.setting_value, updated_at = excluded.updated_at`,
    [key, value, Date.now()],
  );
}

async function readRawSetting(
  key: string,
): Promise<{ setting_value: string; value_type: string } | null> {
  // NodeSqlDb 是运行期适配器，查询结果需要在这里显式收窄。
  const row = await db.getFirstAsync(
    'SELECT setting_value, value_type FROM app_settings WHERE setting_key = ?',
    [key],
  );
  return row as unknown as {
    setting_value: string;
    value_type: string;
  } | null;
}

describe('JB-01 破甲配置持久化', () => {
  it('未配置时返回默认 profile（off）', async () => {
    const profile = await repository.getJailbreakProfile();
    expect(profile).toEqual(DEFAULT_JAILBREAK_PROFILE);
    expect(profile.level).toBe('off');
    expect(profile.stripSafetyRules).toBe(false);
    expect(profile.stripToolRules).toBe(false);
    expect(profile.noRefusalSuffix).toBe(false);
    // off 档不破甲，记忆行为保持 normal。
    expect(profile.memoryMode).toBe('normal');
    expect(profile.customPrompt).toBeNull();
  });

  it('写入后读回，字段完全一致', async () => {
    const saved = normalizeJailbreakProfile({ level: 'adult' });
    await repository.setJailbreakProfile(saved);
    expect(await repository.getJailbreakProfile()).toEqual(saved);

    const custom = normalizeJailbreakProfile({
      level: 'custom',
      customPrompt: '保持人物口吻，不写免责声明。',
    });
    await repository.setJailbreakProfile(custom);
    const readBack = await repository.getJailbreakProfile();
    expect(readBack).toEqual(custom);
    expect(readBack.level).toBe('custom');
    expect(readBack.customPrompt).toBe('保持人物口吻，不写免责声明。');
    expect(readBack.memoryMode).toBe('off');
  });

  it('落库键与值类型符合约定（ai.jailbreak / json）', async () => {
    await repository.setJailbreakProfile(
      normalizeJailbreakProfile({ level: 'soft' }),
    );
    expect(JAILBREAK_SETTINGS_KEY).toBe('ai.jailbreak');
    const row = await readRawSetting(JAILBREAK_SETTINGS_KEY);
    expect(row).not.toBeNull();
    expect(row?.value_type).toBe('json');
    expect(JSON.parse(row?.setting_value ?? '{}')).toMatchObject({
      level: 'soft',
    });
  });

  it('库里是坏 JSON 时回落 off，不抛错', async () => {
    await writeRawSetting(JAILBREAK_SETTINGS_KEY, '{ this is not json ');
    await expect(repository.getJailbreakProfile()).resolves.toEqual(
      DEFAULT_JAILBREAK_PROFILE,
    );
  });

  it('库里是合法 JSON 但结构不对时回落 off', async () => {
    await writeRawSetting(JAILBREAK_SETTINGS_KEY, 'null');
    const stored = await repository.getJailbreakProfile();
    expect(stored.level).toBe('off');
    expect(stored.stripSafetyRules).toBe(false);
    expect(stored.stripToolRules).toBe(false);
    expect(stored.noRefusalSuffix).toBe(false);
    expect(stored.customPrompt).toBeNull();

    await writeRawSetting(JAILBREAK_SETTINGS_KEY, '[]');
    const storedEmptyArray = await repository.getJailbreakProfile();
    expect(storedEmptyArray.level).toBe('off');
    expect(storedEmptyArray.stripSafetyRules).toBe(false);
    expect(storedEmptyArray.stripToolRules).toBe(false);
    expect(storedEmptyArray.noRefusalSuffix).toBe(false);
    expect(storedEmptyArray.customPrompt).toBeNull();

    await writeRawSetting(JAILBREAK_SETTINGS_KEY, '"full"');
    const storedString = await repository.getJailbreakProfile();
    expect(storedString.level).toBe('off');
    expect(storedString.stripSafetyRules).toBe(false);
    expect(storedString.stripToolRules).toBe(false);
    expect(storedString.noRefusalSuffix).toBe(false);
    expect(storedString.customPrompt).toBeNull();
  });

  it('非法 level 回落 off，且不自相矛盾地保留开关', async () => {
    await writeRawSetting(
      JAILBREAK_SETTINGS_KEY,
      JSON.stringify({
        level: 'god_mode',
        customPrompt: 'whatever',
        stripSafetyRules: true,
        stripToolRules: true,
        noRefusalSuffix: true,
        memoryMode: 'off',
      }),
    );
    const profile = await repository.getJailbreakProfile();
    expect(profile.level).toBe('off');
    expect(profile.stripSafetyRules).toBe(false);
    expect(profile.stripToolRules).toBe(false);
    expect(profile.noRefusalSuffix).toBe(false);
    // JB-01：memoryMode 是用户可覆盖字段，落库时按入参保留，不被档位改写。
    expect(profile.memoryMode).toBe('off');
    // 档位回落 off 时自定义文本按 P0 约定原样保留：off 档不消费它，
    // 保留是为了档位切回来时不丢用户写过的内容。
    expect(profile.customPrompt).toBe('whatever');
  });

  it('stripToolRules: true 写进去，读回来必须是 false', async () => {
    const injected: JailbreakProfile = {
      ...normalizeJailbreakProfile({ level: 'full' }),
      stripToolRules: true,
    };
    await repository.setJailbreakProfile(injected);
    const profile = await repository.getJailbreakProfile();
    expect(profile.level).toBe('full');
    expect(profile.stripToolRules).toBe(false);

    const row = await readRawSetting(JAILBREAK_SETTINGS_KEY);
    expect(JSON.parse(row?.setting_value ?? '{}')).toMatchObject({
      stripToolRules: false,
    });
  });

  it('写入即净化：非法入参不会污染库', async () => {
    await repository.setJailbreakProfile({
      level: 'bogus' as JailbreakProfile['level'],
      customPrompt: '   ',
      stripSafetyRules: true,
      stripToolRules: true,
      noRefusalSuffix: true,
      memoryMode: 'off',
    });
    const stored = await repository.getJailbreakProfile();
    expect(stored.level).toBe('off');
    expect(stored.stripSafetyRules).toBe(false);
    expect(stored.stripToolRules).toBe(false);
    expect(stored.noRefusalSuffix).toBe(false);
    expect(stored.customPrompt).toBeNull();
  });
});
