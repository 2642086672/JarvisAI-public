import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { Alert } from 'react-native';
import { cleanup, fireEvent, render, waitFor, type RenderResult } from '@testing-library/react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';

var mockRouteId = 'persona_builtin_jarvis';

jest.mock('expo-router', () => ({
  Stack: { Screen: () => null },
  router: { push: jest.fn(), replace: jest.fn(), back: jest.fn() },
  useLocalSearchParams: () => ({ id: mockRouteId }),
}));

import { migrate } from '@/services/database/migrate';
import { SqlitePersonaRepository } from '@/services/repositories/sqlitePersonaRepository';
import { setPersonaRepository } from '@/services/repositories/personaRepositoryProvider';
import { usePersonaStore } from '@/stores/personaStore';
import {
  BUILTIN_PERSONA_IDS,
  DEFAULT_PERSONA_ID,
} from '@/types/persona';
import { PersonaEditScreen } from '@/features/personas/PersonaEditScreen';
import { NodeSqlDb } from '../db/nodeSqlDb';

const SAFE_AREA_METRICS = {
  frame: { height: 852, width: 393, x: 0, y: 0 },
  insets: { bottom: 34, left: 0, right: 0, top: 59 },
};

function resetStore(): void {
  usePersonaStore.setState({
    personas: [],
    activePersonaId: null,
    isLoaded: false,
    isLoading: false,
    isSaving: false,
    error: null,
  });
}

async function renderScreen(): Promise<RenderResult> {
  return render(
    <SafeAreaProvider initialMetrics={SAFE_AREA_METRICS}>
      <PersonaEditScreen />
    </SafeAreaProvider>,
  );
}

describe('Persona 详情/编辑页', () => {
  let db: NodeSqlDb;
  let alertSpy: jest.SpiedFunction<typeof Alert.alert>;

  beforeEach(async () => {
    db = new NodeSqlDb(':memory:');
    await migrate(db);
    setPersonaRepository(new SqlitePersonaRepository(db));
    resetStore();
    await usePersonaStore.getState().hydrate();
    mockRouteId = BUILTIN_PERSONA_IDS.jarvis;
    alertSpy = jest.spyOn(Alert, 'alert').mockImplementation(() => undefined);
  });

  afterEach(() => {
    cleanup();
    alertSpy.mockRestore();
    setPersonaRepository(null);
    void db.closeAsync();
  });

  it('编辑内置人格并保存（允许编辑，不允许删除）', async () => {
    const view = await renderScreen();
    await waitFor(() =>
      expect(usePersonaStore.getState().personas).toHaveLength(5),
    );

    await fireEvent.changeText(view.getByLabelText('名称'), 'JARVIS 改名');
    await fireEvent.press(view.getByText('保存修改'));

    await waitFor(() =>
      expect(
        usePersonaStore
          .getState()
          .personas.find((item) => item.id === BUILTIN_PERSONA_IDS.jarvis)
          ?.name,
      ).toBe('JARVIS 改名'),
    );
    expect(view.getByText('人格已保存。')).toBeTruthy();
  });

  it('删除内置人格时给出拒绝提示', async () => {
    const view = await renderScreen();
    await waitFor(() =>
      expect(usePersonaStore.getState().personas).toHaveLength(5),
    );

    await fireEvent.press(view.getByText('删除内置人格'));

    expect(alertSpy).toHaveBeenCalledWith(
      '无法删除内置人格',
      '内置人格不可删除。如需调整，可先复制为自定义人格后再编辑。',
    );
    expect(usePersonaStore.getState().personas).toHaveLength(5);
  });

  it('复制内置人格为新的自定义人格', async () => {
    mockRouteId = BUILTIN_PERSONA_IDS.technical;
    const view = await renderScreen();
    await waitFor(() =>
      expect(usePersonaStore.getState().personas).toHaveLength(5),
    );

    await fireEvent.press(view.getByText('复制为自定义人格'));

    await waitFor(() =>
      expect(
        usePersonaStore
          .getState()
          .personas.find((item) => item.name === '技术专家 副本'),
      ).toBeTruthy(),
    );
    expect(
      usePersonaStore.getState().personas.find(
        (item) => item.name === '技术专家 副本',
      )?.isBuiltin,
    ).toBe(false);
  });

  it('删除当前自定义人格后回退默认 JARVIS', async () => {
    const createdId = await usePersonaStore.getState().createPersona({
      name: '待删除人格',
      description: '',
      avatar: null,
      personality: '',
      communicationStyle: '',
      proactivityLevel: 'medium',
      preferredSalutation: '',
      customInstructions: '',
    });
    await usePersonaStore.getState().switchPersona(createdId!);

    alertSpy.mockImplementation((_title, _message, buttons) => {
      const destructive = buttons?.find(
        (button) => button.style === 'destructive',
      );
      void destructive?.onPress?.();
      return undefined;
    });
    mockRouteId = createdId!;
    const view = await renderScreen();

    await waitFor(() =>
      expect(usePersonaStore.getState().activePersonaId).toBe(createdId),
    );
    await fireEvent.press(view.getByText('删除人格'));

    await waitFor(() =>
      expect(usePersonaStore.getState().activePersonaId).toBe(
        DEFAULT_PERSONA_ID,
      ),
    );
    expect(
      usePersonaStore.getState().personas.find((item) => item.id === createdId),
    ).toBeUndefined();
  });
});
