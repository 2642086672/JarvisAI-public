const { afterEach, beforeEach, describe, expect, it } = require('@jest/globals');
const { mkdtempSync, rmSync } = require('node:fs');
const { tmpdir } = require('node:os');
const path = require('node:path');
const { migrate } = require('@/services/database/migrate');
const {
  PersonaRepositoryError,
  SqlitePersonaRepository,
} = require('@/services/repositories/sqlitePersonaRepository');
const {
  BUILTIN_PERSONA_IDS,
  DEFAULT_PERSONA_ID,
} = require('@/types/persona');
const { NodeSqlDb } = require('./nodeSqlDb');

describe('SqlitePersonaRepository', () => {
  let db;
  let repository;

  beforeEach(async () => {
    db = new NodeSqlDb(':memory:');
    await migrate(db);
    repository = new SqlitePersonaRepository(db);
  });

  afterEach(async () => {
    await db.closeAsync();
  });

  it('首次初始化创建五种内置人格并启用默认 JARVIS', async () => {
    const personas = await repository.listPersonas();

    expect(personas).toHaveLength(5);
    expect(personas.filter((item) => item.isBuiltin)).toHaveLength(5);
    expect(
      personas.find((item) => item.id === BUILTIN_PERSONA_IDS.technical).name,
    ).toBe('技术专家');
    const active = personas.find((item) => item.isActive);
    expect(active.id).toBe(DEFAULT_PERSONA_ID);
    expect(active.isDefault).toBe(true);
  });

  it('重复初始化不会重复创建，也不覆盖已有编辑', async () => {
    await repository.updatePersona({
      id: BUILTIN_PERSONA_IDS.jarvis,
      name: 'JARVIS 定制名',
      description: '改过的简介',
      avatar: '⚙️',
      personality: '定制性格',
      communicationStyle: '定制风格',
      proactivityLevel: 'low',
      preferredSalutation: '老板',
      customInstructions: '定制指令',
    });

    await repository.ensureBuiltins();

    const personas = await repository.listPersonas();
    expect(personas).toHaveLength(5);
    expect(
      personas.find((item) => item.id === BUILTIN_PERSONA_IDS.jarvis).name,
    ).toBe('JARVIS 定制名');
  });

  it('创建、编辑、复制与读取自定义人格', async () => {
    const created = await repository.createPersona({
      name: '我的助理',
      description: '自定义简介',
      avatar: '✨',
      personality: '耐心',
      communicationStyle: '温和',
      proactivityLevel: 'high',
      preferredSalutation: '朋友',
      customInstructions: '多给例子',
    });
    expect(created.id).not.toBe('');
    expect(created.isBuiltin).toBe(false);
    expect(created.isDefault).toBe(false);
    expect(created.isActive).toBe(false);

    await repository.updatePersona({
      id: created.id,
      name: '改名后的助理',
      description: '更新简介',
      avatar: null,
      personality: '更耐心',
      communicationStyle: '更温和',
      proactivityLevel: 'low',
      preferredSalutation: '朋友',
      customInstructions: '更多例子',
    });
    const updated = await repository.getPersona(created.id);
    expect(updated.name).toBe('改名后的助理');
    expect(updated.avatar).toBeNull();
    expect(updated.proactivityLevel).toBe('low');

    const copy = await repository.createPersona({
      name: `${updated.name} 副本`,
      description: updated.description,
      avatar: updated.avatar,
      personality: updated.personality,
      communicationStyle: updated.communicationStyle,
      proactivityLevel: updated.proactivityLevel,
      preferredSalutation: updated.preferredSalutation,
      customInstructions: updated.customInstructions,
    });
    expect(copy.id).not.toBe(created.id);
    expect(copy.isBuiltin).toBe(false);
  });

  it('切换当前人格并持久化 is_active', async () => {
    await repository.setActivePersona(BUILTIN_PERSONA_IDS.technical);
    expect((await repository.getActivePersona()).id).toBe(
      BUILTIN_PERSONA_IDS.technical,
    );

    const reopened = new SqlitePersonaRepository(db);
    expect((await reopened.getActivePersona()).id).toBe(
      BUILTIN_PERSONA_IDS.technical,
    );
  });

  it('拒绝删除内置人格', async () => {
    await expect(
      repository.deletePersona(BUILTIN_PERSONA_IDS.jarvis),
    ).rejects.toBeInstanceOf(PersonaRepositoryError);

    const personas = await repository.listPersonas();
    expect(personas).toHaveLength(5);
  });

  it('删除当前自定义人格后自动回退默认 JARVIS', async () => {
    const created = await repository.createPersona({
      name: '临时人格',
      description: '',
      avatar: null,
      personality: '',
      communicationStyle: '',
      proactivityLevel: 'medium',
      preferredSalutation: '',
      customInstructions: '',
    });
    await repository.setActivePersona(created.id);
    expect((await repository.getActivePersona()).id).toBe(created.id);

    await repository.deletePersona(created.id);

    expect((await repository.getActivePersona()).id).toBe(DEFAULT_PERSONA_ID);
    expect(await repository.getPersona(created.id)).toBeNull();
  });

  it('恢复默认人格', async () => {
    await repository.setActivePersona(BUILTIN_PERSONA_IDS.minimal);
    const defaultPersona = await repository.resetToDefaultPersona();

    expect(defaultPersona.id).toBe(DEFAULT_PERSONA_ID);
    expect((await repository.getActivePersona()).id).toBe(DEFAULT_PERSONA_ID);
  });

  it('拒绝空名称', async () => {
    await expect(
      repository.createPersona({
        name: '   ',
        description: '',
        avatar: null,
        personality: '',
        communicationStyle: '',
        proactivityLevel: 'medium',
        preferredSalutation: '',
        customInstructions: '',
      }),
    ).rejects.toBeInstanceOf(PersonaRepositoryError);
  });

  it('SQLite 重启后仍保留 Persona 与激活状态', async () => {
    const directory = mkdtempSync(path.join(tmpdir(), 'jarvis-persona-'));
    const databasePath = path.join(directory, 'jarvisai.db');
    const fileDb = new NodeSqlDb(databasePath);
    await migrate(fileDb);
    const fileRepository = new SqlitePersonaRepository(fileDb);

    await fileRepository.setActivePersona(BUILTIN_PERSONA_IDS.business);
    await fileRepository.createPersona({
      name: '持久化人格',
      description: '重启后仍在',
      avatar: '💾',
      personality: '可靠',
      communicationStyle: '简洁',
      proactivityLevel: 'medium',
      preferredSalutation: '',
      customInstructions: '',
    });
    await fileDb.closeAsync();

    const reopenedDb = new NodeSqlDb(databasePath);
    await migrate(reopenedDb);
    const reopened = new SqlitePersonaRepository(reopenedDb);
    const personas = await reopened.listPersonas();

    expect(personas.find((item) => item.name === '持久化人格')).toBeTruthy();
    expect((await reopened.getActivePersona()).id).toBe(
      BUILTIN_PERSONA_IDS.business,
    );

    await reopenedDb.closeAsync();
    rmSync(directory, { force: true, recursive: true });
  });
});
