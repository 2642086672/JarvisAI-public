import { create } from 'zustand';
import type { Id } from '@/types/jarvis-contracts';
import type {
  NewPersonaInput,
  Persona,
  PersonaUpdateInput,
} from '@/types/persona';
import { logger } from '@/utils/logger';
import { PersonaRepositoryError } from '@/services/repositories/sqlitePersonaRepository';
import {
  getPersonaRepository,
  initializePersonaRepository,
} from '@/services/repositories/personaRepositoryProvider';

/**
 * Persona 管理 Store。
 *
 * 人格内容与 Provider / Model / Conversation 状态分离；
 * 日志只记录通用错误，不写入人格内容。
 */

export type PersonaState = {
  personas: Persona[];
  activePersonaId: Id | null;
  isLoaded: boolean;
  isLoading: boolean;
  isSaving: boolean;
  error: string | null;

  hydrate: () => Promise<void>;
  createPersona: (input: NewPersonaInput) => Promise<Id | null>;
  updatePersona: (input: PersonaUpdateInput) => Promise<boolean>;
  deletePersona: (id: Id) => Promise<boolean>;
  copyPersona: (id: Id) => Promise<Id | null>;
  switchPersona: (id: Id) => Promise<boolean>;
  resetToDefaultPersona: () => Promise<boolean>;
  clearError: () => void;
};

function upsertPersona(personas: Persona[], next: Persona): Persona[] {
  const exists = personas.some((item) => item.id === next.id);
  if (!exists) {
    return [...personas, next].sort(
      (left, right) =>
        left.sortOrder - right.sortOrder ||
        left.createdAt - right.createdAt ||
        left.id.localeCompare(right.id),
    );
  }
  return personas.map((item) => (item.id === next.id ? next : item));
}

function normalizeActiveAfterChange(
  personas: Persona[],
  previousActiveId: Id | null,
): { personas: Persona[]; activePersonaId: Id | null } {
  const active = personas.find((item) => item.isActive) ?? null;
  if (active !== null) {
    return {
      personas: personas.map((item) => ({
        ...item,
        isActive: item.id === active.id,
      })),
      activePersonaId: active.id,
    };
  }

  const fallback =
    personas.find((item) => item.isDefault) ??
    personas[0] ??
    null;
  if (fallback === null) {
    return { personas, activePersonaId: previousActiveId };
  }
  return {
    personas: personas.map((item) =>
      item.id === fallback.id ? { ...item, isActive: true } : item,
    ),
    activePersonaId: fallback.id,
  };
}

function friendlyError(error: unknown, fallback: string): string {
  if (error instanceof PersonaRepositoryError) {
    return error.message;
  }
  return fallback;
}

export const usePersonaStore = create<PersonaState>((set, get) => ({
  personas: [],
  activePersonaId: null,
  isLoaded: false,
  isLoading: false,
  isSaving: false,
  error: null,

  hydrate: async () => {
    if (get().isLoading || get().isLoaded) {
      return;
    }
    set({ isLoading: true, error: null });
    try {
      const repository =
        getPersonaRepository() ?? (await initializePersonaRepository());
      await repository.ensureBuiltins();
      const personas = [...(await repository.listPersonas())];
      const active = personas.find((item) => item.isActive) ?? null;
      set({
        personas,
        activePersonaId: active?.id ?? null,
        isLoaded: true,
        isLoading: false,
      });
    } catch (error) {
      logger.error('Persona 列表加载失败');
      set({
        isLoading: false,
        isLoaded: true,
        error: '本地数据库读取失败，Persona 配置当前不可用。',
      });
    }
  },

  createPersona: async (input) => {
    set({ isSaving: true, error: null });
    try {
      const repository =
        getPersonaRepository() ?? (await initializePersonaRepository());
      const created = await repository.createPersona(input);
      set((state) => ({
        personas: upsertPersona(state.personas, created),
        isSaving: false,
      }));
      return created.id;
    } catch (error) {
      logger.error('创建 Persona 失败');
      set({
        isSaving: false,
        error: friendlyError(error, '保存 Persona 失败，请稍后重试。'),
      });
      return null;
    }
  },

  updatePersona: async (input) => {
    set({ isSaving: true, error: null });
    try {
      const repository =
        getPersonaRepository() ?? (await initializePersonaRepository());
      await repository.updatePersona(input);
      const updated = await repository.getPersona(input.id);
      if (updated === null) {
        throw new Error('update failed');
      }
      set((state) => ({
        personas: upsertPersona(state.personas, updated),
        isSaving: false,
      }));
      return true;
    } catch (error) {
      logger.error('更新 Persona 失败');
      set({
        isSaving: false,
        error: friendlyError(error, '保存 Persona 失败，请稍后重试。'),
      });
      return false;
    }
  },

  deletePersona: async (id) => {
    set({ isSaving: true, error: null });
    try {
      const repository =
        getPersonaRepository() ?? (await initializePersonaRepository());
      await repository.deletePersona(id);
      const personas = [...(await repository.listPersonas())];
      const normalized = normalizeActiveAfterChange(
        personas,
        get().activePersonaId,
      );
      set({
        personas: normalized.personas,
        activePersonaId: normalized.activePersonaId,
        isSaving: false,
      });
      return true;
    } catch (error) {
      logger.error('删除 Persona 失败');
      set({
        isSaving: false,
        error: friendlyError(error, '删除 Persona 失败，请稍后重试。'),
      });
      return false;
    }
  },

  copyPersona: async (id) => {
    set({ isSaving: true, error: null });
    try {
      const repository =
        getPersonaRepository() ?? (await initializePersonaRepository());
      const source = get().personas.find((item) => item.id === id);
      if (source === undefined) {
        throw new Error('persona missing');
      }
      const created = await repository.createPersona({
        name: `${source.name} 副本`,
        description: source.description,
        avatar: source.avatar,
        personality: source.personality,
        communicationStyle: source.communicationStyle,
        proactivityLevel: source.proactivityLevel,
        preferredSalutation: source.preferredSalutation,
        customInstructions: source.customInstructions,
      });
      set((state) => ({
        personas: upsertPersona(state.personas, created),
        isSaving: false,
      }));
      return created.id;
    } catch (error) {
      logger.error('复制 Persona 失败');
      set({
        isSaving: false,
        error: friendlyError(error, '复制 Persona 失败，请稍后重试。'),
      });
      return null;
    }
  },

  switchPersona: async (id) => {
    set({ error: null });
    try {
      const repository =
        getPersonaRepository() ?? (await initializePersonaRepository());
      await repository.setActivePersona(id);
      const personas = await repository.listPersonas();
      set({
        personas: [...personas],
        activePersonaId: id,
      });
      return true;
    } catch (error) {
      logger.error('切换 Persona 失败');
      set({
        error: friendlyError(error, '切换 Persona 失败，请稍后重试。'),
      });
      return false;
    }
  },

  resetToDefaultPersona: async () => {
    set({ isSaving: true, error: null });
    try {
      const repository =
        getPersonaRepository() ?? (await initializePersonaRepository());
      const defaultPersona = await repository.resetToDefaultPersona();
      const personas = await repository.listPersonas();
      set({
        personas: [...personas],
        activePersonaId: defaultPersona.id,
        isSaving: false,
      });
      return true;
    } catch (error) {
      logger.error('恢复默认 Persona 失败');
      set({
        isSaving: false,
        error: friendlyError(error, '恢复默认 Persona 失败，请稍后重试。'),
      });
      return false;
    }
  },

  clearError: () => set({ error: null }),
}));
