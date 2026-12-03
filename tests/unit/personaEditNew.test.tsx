import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { cleanup, fireEvent, render, waitFor, type RenderResult } from '@testing-library/react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';

jest.mock('expo-router', () => ({
  Stack: { Screen: () => null },
  router: { push: jest.fn(), replace: jest.fn(), back: jest.fn() },
  useLocalSearchParams: () => ({}),
}));

import { migrate } from '@/services/database/migrate';
import { SqlitePersonaRepository } from '@/services/repositories/sqlitePersonaRepository';
import { setPersonaRepository } from '@/services/repositories/personaRepositoryProvider';
import { usePersonaStore } from '@/stores/personaStore';
import { PersonaEditScreen } from '@/features/personas/PersonaEditScreen';
import { NodeSqlDb } from '../db/nodeSqlDb';

const SAFE_AREA_METRICS = {
  frame: { height: 852, width: 393, x: 0, y: 0 },
  insets: { bottom: 34, left: 0, right: 0, top: 59 },
};

describe('Persona 新建页', () => {
  let db: NodeSqlDb;

  beforeEach(async () => {
    db = new NodeSqlDb(':memory:');
    await migrate(db);
    setPersonaRepository(new SqlitePersonaRepository(db));
    usePersonaStore.setState({
      personas: [],
      activePersonaId: null,
      isLoaded: false,
      isLoading: false,
      isSaving: false,
      error: null,
    });
  });

  afterEach(() => {
    cleanup();
    setPersonaRepository(null);
    void db.closeAsync();
  });

  it('创建自定义人格并写入 Store 与 SQLite', async () => {
    await usePersonaStore.getState().hydrate();
    const view: RenderResult = await render(
      <SafeAreaProvider initialMetrics={SAFE_AREA_METRICS}>
        <PersonaEditScreen />
      </SafeAreaProvider>,
    );

    await fireEvent.changeText(view.getByLabelText('名称'), '测试新人格');
    await fireEvent.changeText(
      view.getByLabelText('简介'),
      '一个用于 UI 测试的人格',
    );
    await fireEvent.changeText(view.getByLabelText('性格特点'), '严谨');
    await fireEvent.changeText(view.getByLabelText('说话风格'), '简洁');
    await fireEvent.changeText(
      view.getByLabelText('自定义系统指令'),
      '回答要带例子',
    );

    await fireEvent.press(view.getByText('创建人格'));

    await waitFor(() => {
      const created = usePersonaStore
        .getState()
        .personas.find((item) => item.name === '测试新人格');
      expect(created).toBeTruthy();
      expect(created?.isBuiltin).toBe(false);
    });
    const repository = new SqlitePersonaRepository(db);
    const stored = (await repository.listPersonas()).find(
      (item) => item.name === '测试新人格',
    );
    expect(stored?.customInstructions).toBe('回答要带例子');
  });

  it('空名称时显示校验错误', async () => {
    const view: RenderResult = await render(
      <SafeAreaProvider initialMetrics={SAFE_AREA_METRICS}>
        <PersonaEditScreen />
      </SafeAreaProvider>,
    );

    await fireEvent.press(view.getByText('创建人格'));

    expect(view.getByText('请填写人格名称。')).toBeTruthy();
    expect(view.getByText('请检查输入')).toBeTruthy();
  });
});
