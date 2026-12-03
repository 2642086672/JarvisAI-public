import { afterEach, beforeEach, describe, expect, it } from '@jest/globals';
import { migrate } from '@/services/database/migrate';
import { SqlitePersonaRepository } from '@/services/repositories/sqlitePersonaRepository';
import { setPersonaRepository } from '@/services/repositories/personaRepositoryProvider';
import { usePersonaStore } from '@/stores/personaStore';
import {
  BUILTIN_PERSONA_IDS,
  DEFAULT_PERSONA_ID,
} from '@/types/persona';
import { NodeSqlDb } from '../db/nodeSqlDb';

function customInput(name: string) {
  return {
    name,
    description: `${name} 简介`,
    avatar: '✨',
    personality: '耐心',
    communicationStyle: '温和',
    proactivityLevel: 'medium' as const,
    preferredSalutation: '你',
    customInstructions: '',
  };
}

function resetStoreState(): void {
  usePersonaStore.setState({
    personas: [],
    activePersonaId: null,
    isLoaded: false,
    isLoading: false,
    isSaving: false,
    error: null,
  });
}

describe('personaStore', () => {
  let db: NodeSqlDb;
  let repository: SqlitePersonaRepository;

  beforeEach(async () => {
    db = new NodeSqlDb(':memory:');
    await migrate(db);
    repository = new SqlitePersonaRepository(db);
    setPersonaRepository(repository);
    resetStoreState();
  });

  afterEach(async () => {
    setPersonaRepository(null);
    await db.closeAsync();
  });

  it('hydrate 恢复五种内置人格与默认激活状态', async () => {
    await usePersonaStore.getState().hydrate();

    const state = usePersonaStore.getState();
    expect(state.personas).toHaveLength(5);
    expect(state.activePersonaId).toBe(DEFAULT_PERSONA_ID);
    expect(state.personas.find((item) => item.id === DEFAULT_PERSONA_ID)?.name).toBe(
      'JARVIS',
    );
  });

  it('创建、编辑与复制自定义人格', async () => {
    await usePersonaStore.getState().hydrate();
    const createdId = await usePersonaStore
      .getState()
      .createPersona(customInput('我的助理'));

    expect(createdId).not.toBeNull();
    let state = usePersonaStore.getState();
    let created = state.personas.find((item) => item.id === createdId);
    expect(created?.name).toBe('我的助理');
    expect(created?.isBuiltin).toBe(false);

    const ok = await usePersonaStore
      .getState()
      .updatePersona({
        id: createdId!,
        ...customInput('改名后的助理'),
      });
    expect(ok).toBe(true);
    state = usePersonaStore.getState();
    expect(state.personas.find((item) => item.id === createdId)?.name).toBe(
      '改名后的助理',
    );

    const copyId = await usePersonaStore.getState().copyPersona(createdId!);
    expect(copyId).not.toBeNull();
    expect(copyId).not.toBe(createdId);
    const copy = usePersonaStore
      .getState()
      .personas.find((item) => item.id === copyId);
    expect(copy?.name).toBe('改名后的助理 副本');
    expect(copy?.isBuiltin).toBe(false);
    expect(copy?.isActive).toBe(false);
  });

  it('切换人格并持久化 active 状态', async () => {
    await usePersonaStore.getState().hydrate();
    const ok = await usePersonaStore
      .getState()
      .switchPersona(BUILTIN_PERSONA_IDS.business);

    expect(ok).toBe(true);
    expect(usePersonaStore.getState().activePersonaId).toBe(
      BUILTIN_PERSONA_IDS.business,
    );
    expect((await repository.getActivePersona())?.id).toBe(
      BUILTIN_PERSONA_IDS.business,
    );
    expect(
      usePersonaStore
        .getState()
        .personas.find((item) => item.id === BUILTIN_PERSONA_IDS.business)
        ?.isActive,
    ).toBe(true);
  });

  it('删除内置人格被拒绝', async () => {
    await usePersonaStore.getState().hydrate();
    const ok = await usePersonaStore
      .getState()
      .deletePersona(BUILTIN_PERSONA_IDS.jarvis);

    expect(ok).toBe(false);
    expect(usePersonaStore.getState().error).toContain('内置人格不可删除');
    expect(usePersonaStore.getState().personas).toHaveLength(5);
  });

  it('删除当前自定义人格后回退默认 JARVIS', async () => {
    await usePersonaStore.getState().hydrate();
    const createdId = await usePersonaStore
      .getState()
      .createPersona(customInput('临时人格'));
    await usePersonaStore.getState().switchPersona(createdId!);

    const ok = await usePersonaStore.getState().deletePersona(createdId!);
    expect(ok).toBe(true);
    expect(usePersonaStore.getState().activePersonaId).toBe(
      DEFAULT_PERSONA_ID,
    );
    expect(usePersonaStore.getState().personas.find(
      (item) => item.id === createdId,
    )).toBeUndefined();
  });

  it('恢复默认人格', async () => {
    await usePersonaStore.getState().hydrate();
    await usePersonaStore.getState().switchPersona(BUILTIN_PERSONA_IDS.minimal);
    const ok = await usePersonaStore.getState().resetToDefaultPersona();

    expect(ok).toBe(true);
    expect(usePersonaStore.getState().activePersonaId).toBe(
      DEFAULT_PERSONA_ID,
    );
  });

  it('复制内置人格会得到 isBuiltin=false 的新记录', async () => {
    await usePersonaStore.getState().hydrate();
    const copyId = await usePersonaStore
      .getState()
      .copyPersona(BUILTIN_PERSONA_IDS.technical);

    expect(copyId).not.toBeNull();
    const copy = usePersonaStore
      .getState()
      .personas.find((item) => item.id === copyId);
    expect(copy?.isBuiltin).toBe(false);
    expect(copy?.name).toBe('技术专家 副本');
  });
});
