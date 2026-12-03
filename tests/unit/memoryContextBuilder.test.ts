import { describe, expect, it } from '@jest/globals';
import {
  buildMemoryContext,
  policyForPersona,
  MEMORY_TYPE_LABELS,
} from '@/services/jme/memoryContextBuilder';
import type { JmeMemoryItem } from '@/types/jme';
import type { Persona } from '@/types/persona';
import { BUILTIN_PERSONA_IDS } from '@/types/persona';

function item(overrides: Partial<JmeMemoryItem> = {}): JmeMemoryItem {
  return {
    memory_id: 'm1',
    content: '记忆内容',
    summary: null,
    memory_type: 'SEMANTIC',
    importance: 5,
    confidence: 0.8,
    created_at: '2026-01-01T00:00:00Z',
    score: 0.5,
    sources: ['fts5'],
    ...overrides,
  };
}

function persona(id: string): Persona {
  return {
    id,
    name: id,
    description: '',
    avatar: null,
    personality: '',
    communicationStyle: '',
    proactivityLevel: 'medium',
    preferredSalutation: '',
    customInstructions: '',
    isBuiltin: true,
    isDefault: false,
    isActive: true,
    createdAt: 0,
    updatedAt: 0,
    sortOrder: 0,
  };
}

const POLICY = {
  maxResults: 6,
  maxContextChars: 2400,
  minScore: 0,
  typeBoost: {},
};

describe('memoryContextBuilder', () => {
  it('不同 Persona 使用不同检索策略，但共用同一 JME', () => {
    const minimal = policyForPersona(persona(BUILTIN_PERSONA_IDS.minimal));
    const jarvis = policyForPersona(persona(BUILTIN_PERSONA_IDS.jarvis));
    const technical = policyForPersona(persona(BUILTIN_PERSONA_IDS.technical));
    expect(minimal.maxResults).toBe(3);
    expect(minimal.minScore).toBe(0.25);
    expect(jarvis.maxResults).toBe(8);
    expect(technical.typeBoost.PROJECT).toBe(1.35);
    expect(policyForPersona(null).maxResults).toBe(6);
  });

  it('按类型分组并保留类型与检索来源信息', () => {
    const built = buildMemoryContext(
      [
        item({ memory_id: 'p1', memory_type: 'PROFILE', content: '用户偏好简洁回答' }),
        item({ memory_id: 'j1', memory_type: 'PROJECT', content: '项目使用 SQLite' }),
      ],
      POLICY,
    );
    expect(built.context).toContain(MEMORY_TYPE_LABELS.PROFILE);
    expect(built.context).toContain(MEMORY_TYPE_LABELS.PROJECT);
    expect(built.context).toContain('fts5');
    expect(built.items).toHaveLength(2);
  });

  it('过滤低分记忆并限制条数', () => {
    const built = buildMemoryContext(
      [
        item({ memory_id: 'a', score: 0.9 }),
        item({ memory_id: 'b', score: 0.8 }),
        item({ memory_id: 'c', score: 0.1 }),
      ],
      { ...POLICY, maxResults: 2, minScore: 0.5 },
    );
    expect(built.items).toHaveLength(2);
    expect(built.items.map((entry) => entry.memory_id)).toEqual(['a', 'b']);
  });

  it('按 Persona 类型权重排序', () => {
    const built = buildMemoryContext(
      [
        item({ memory_id: 'proj', memory_type: 'PROJECT', score: 0.5 }),
        item({ memory_id: 'epi', memory_type: 'EPISODIC', score: 0.5 }),
      ],
      { ...POLICY, typeBoost: { PROJECT: 1.5, EPISODIC: 1 } },
    );
    expect(built.items[0]?.memory_id).toBe('proj');
  });

  it('超过字符预算时截断并标记', () => {
    const built = buildMemoryContext(
      [item({ memory_id: 'a', content: '很长的内容'.repeat(40) })],
      { ...POLICY, maxContextChars: 80 },
    );
    expect(built.context.length).toBeLessThanOrEqual(120);
    expect(built.truncated).toBe(true);
  });

  it('空结果返回空上下文', () => {
    const built = buildMemoryContext([], POLICY);
    expect(built.context).toBe('');
    expect(built.items).toHaveLength(0);
    expect(built.truncated).toBe(false);
  });
});
