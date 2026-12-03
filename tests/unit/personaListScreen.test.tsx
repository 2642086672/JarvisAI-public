import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { cleanup, fireEvent, render, waitFor, type RenderResult } from '@testing-library/react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { router as expoRouter } from 'expo-router';

jest.mock('expo-router', () => ({
  Stack: { Screen: () => null },
  router: { push: jest.fn(), replace: jest.fn(), back: jest.fn() },
  useLocalSearchParams: () => ({}),
}));

import { migrate } from '@/services/database/migrate';
import { SqlitePersonaRepository } from '@/services/repositories/sqlitePersonaRepository';
import { setPersonaRepository } from '@/services/repositories/personaRepositoryProvider';
import { usePersonaStore } from '@/stores/personaStore';
import { BUILTIN_PERSONA_IDS, DEFAULT_PERSONA_ID } from '@/types/persona';
import { PersonaListScreen } from '@/features/personas/PersonaListScreen';
import { NodeSqlDb } from '../db/nodeSqlDb';

const SAFE_AREA_METRICS = {
  frame: { height: 852, width: 393, x: 0, y: 0 },
  insets: { bottom: 34, left: 0, right: 0, top: 59 },
};

describe('Persona 列表页', () => {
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

  it('展示五种内置人格并标识当前激活人格', async () => {
    const view: RenderResult = await render(
      <SafeAreaProvider initialMetrics={SAFE_AREA_METRICS}>
        <PersonaListScreen />
      </SafeAreaProvider>,
    );

    await waitFor(() =>
      expect(usePersonaStore.getState().isLoaded).toBe(true),
    );
    expect(view.getByText('内置人格（5）')).toBeTruthy();
    expect(view.getByText('自定义人格（0）')).toBeTruthy();
    expect(view.getAllByText(/JARVIS/).length).toBeGreaterThan(0);
    expect(view.getAllByText(/技术专家/).length).toBeGreaterThan(0);
    expect(view.getAllByText(/商业顾问/).length).toBeGreaterThan(0);
    expect(view.getAllByText(/知心伙伴/).length).toBeGreaterThan(0);
    expect(view.getAllByText(/极简助手/).length).toBeGreaterThan(0);
    expect(view.getByText('✓ 当前')).toBeTruthy();
  });

  it('点击切换后立即更新当前人格并给出反馈', async () => {
    const view: RenderResult = await render(
      <SafeAreaProvider initialMetrics={SAFE_AREA_METRICS}>
        <PersonaListScreen />
      </SafeAreaProvider>,
    );
    await waitFor(() =>
      expect(usePersonaStore.getState().isLoaded).toBe(true),
    );

    await fireEvent.press(view.getByLabelText('切换到 技术专家'));

    await waitFor(() =>
      expect(usePersonaStore.getState().activePersonaId).toBe(
        BUILTIN_PERSONA_IDS.technical,
      ),
    );
    expect(view.getByText('已切换到「技术专家」，下一条消息将使用新人格。')).toBeTruthy();
    expect(usePersonaStore.getState().activePersonaId).not.toBe(
      DEFAULT_PERSONA_ID,
    );
  });

  it('恢复默认 JARVIS', async () => {
    await usePersonaStore.getState().hydrate();
    await usePersonaStore.getState().switchPersona(BUILTIN_PERSONA_IDS.minimal);

    const view: RenderResult = await render(
      <SafeAreaProvider initialMetrics={SAFE_AREA_METRICS}>
        <PersonaListScreen />
      </SafeAreaProvider>,
    );
    await waitFor(() =>
      expect(usePersonaStore.getState().activePersonaId).toBe(
        BUILTIN_PERSONA_IDS.minimal,
      ),
    );

    await fireEvent.press(view.getByText('恢复默认 JARVIS'));

    await waitFor(() =>
      expect(usePersonaStore.getState().activePersonaId).toBe(
        DEFAULT_PERSONA_ID,
      ),
    );
  });

  it('进入新建人格页', async () => {
    const view: RenderResult = await render(
      <SafeAreaProvider initialMetrics={SAFE_AREA_METRICS}>
        <PersonaListScreen />
      </SafeAreaProvider>,
    );
    await waitFor(() =>
      expect(usePersonaStore.getState().isLoaded).toBe(true),
    );

    await fireEvent.press(view.getByText('新建人格'));
    expect(expoRouter.push).toHaveBeenCalledWith('/personas/edit');
  });
});
