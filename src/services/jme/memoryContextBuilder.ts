import type { JmeMemoryItem, JmeMemoryType } from '@/types/jme';
import type { Persona } from '@/types/persona';
import { BUILTIN_PERSONA_IDS } from '@/types/persona';

/**
 * 记忆上下文构建（JME-6）。
 *
 * - 不同 Persona 使用不同的检索策略（条数/字符预算/相关度阈值/类型权重）；
 * - 所有 Persona 共用同一个 JME，不建立多套记忆库；
 * - 只注入与当前消息相关的记忆，按类型分组，保留类型与检索来源信息；
 * - 严格限制条数与总字符数，记忆内容不覆盖系统安全规则。
 */

export interface MemoryRetrievalPolicy {
  maxResults: number;
  maxContextChars: number;
  minScore: number;
  typeBoost: Partial<Record<JmeMemoryType, number>>;
}

const BASE_POLICY: MemoryRetrievalPolicy = {
  maxResults: 6,
  maxContextChars: 2400,
  minScore: 0.1,
  typeBoost: {},
};

const PERSONA_POLICIES: Record<string, MemoryRetrievalPolicy> = {
  [BUILTIN_PERSONA_IDS.jarvis]: {
    maxResults: 8,
    maxContextChars: 3000,
    minScore: 0,
    typeBoost: { PROFILE: 1.25, PROJECT: 1.2, EPISODIC: 1.1, SEMANTIC: 1 },
  },
  [BUILTIN_PERSONA_IDS.technical]: {
    maxResults: 8,
    maxContextChars: 2800,
    minScore: 0.1,
    typeBoost: { PROJECT: 1.35, SEMANTIC: 1.2, WORKING: 1.1, EPISODIC: 0.9 },
  },
  [BUILTIN_PERSONA_IDS.business]: {
    maxResults: 8,
    maxContextChars: 2800,
    minScore: 0.1,
    typeBoost: { PROJECT: 1.35, SEMANTIC: 1.1, PROFILE: 1.0 },
  },
  [BUILTIN_PERSONA_IDS.companion]: {
    maxResults: 8,
    maxContextChars: 3000,
    minScore: 0.05,
    typeBoost: { EPISODIC: 1.35, PROFILE: 1.2, REFLECTION: 1.1 },
  },
  [BUILTIN_PERSONA_IDS.minimal]: {
    maxResults: 3,
    maxContextChars: 1200,
    minScore: 0.25,
    typeBoost: {},
  },
};

export function policyForPersona(persona: Persona | null): MemoryRetrievalPolicy {
  if (persona === null) {
    return BASE_POLICY;
  }
  return PERSONA_POLICIES[persona.id] ?? BASE_POLICY;
}

const TYPE_ORDER: readonly JmeMemoryType[] = [
  'PROFILE',
  'PROJECT',
  'EPISODIC',
  'SEMANTIC',
  'WORKING',
  'REFLECTION',
];

export const MEMORY_TYPE_LABELS: Record<JmeMemoryType, string> = {
  PROFILE: '用户事实',
  PROJECT: '项目上下文',
  EPISODIC: '历史经历',
  SEMANTIC: '通用认知',
  WORKING: '工作记忆',
  REFLECTION: '反思总结',
};

export interface BuiltMemoryContext {
  context: string;
  items: readonly JmeMemoryItem[];
  truncated: boolean;
}

function rankScore(item: JmeMemoryItem, policy: MemoryRetrievalPolicy): number {
  const boost = policy.typeBoost[item.memory_type] ?? 1;
  return item.score * boost * (0.8 + 0.2 * Math.min(item.importance / 10, 1));
}

export function buildMemoryContext(
  items: readonly JmeMemoryItem[],
  policy: MemoryRetrievalPolicy,
): BuiltMemoryContext {
  const eligible = items
    .filter((item) => item.content.trim().length > 0)
    .filter((item) => item.score >= policy.minScore)
    .map((item) => ({ item, rank: rankScore(item, policy) }))
    .sort((left, right) => {
      if (right.rank !== left.rank) {
        return right.rank - left.rank;
      }
      return right.item.importance - left.item.importance;
    })
    .slice(0, Math.max(1, policy.maxResults))
    .map((entry) => entry.item);

  const groups = new Map<JmeMemoryType, JmeMemoryItem[]>();
  for (const item of eligible) {
    const list = groups.get(item.memory_type) ?? [];
    list.push(item);
    groups.set(item.memory_type, list);
  }

  const sections: string[] = [];
  let used = 0;
  let truncated = false;

  for (const type of TYPE_ORDER) {
    const group = groups.get(type);
    if (group === undefined || group.length === 0) {
      continue;
    }
    const header = `## ${MEMORY_TYPE_LABELS[type]}`;
    const lines: string[] = [];
    let groupUsed = 0;
    for (const item of group) {
      const source = item.sources.length > 0 ? item.sources.join('+') : 'memory';
      const score = item.score > 0 ? ` · 相关度 ${item.score.toFixed(2)}` : '';
      const summary =
        item.summary !== null && item.summary.trim().length > 0
          ? `${item.summary.trim()}：`
          : '';
      const line = `- ${summary}${item.content.replace(/\s+/g, ' ').trim()}（${source}${score}）`;
      // 第一行需要额外容纳分组标题，其余行只计分隔开销。
      const overhead = lines.length === 0 ? header.length + 4 : 2;
      if (used + groupUsed + line.length + overhead > policy.maxContextChars) {
        truncated = true;
        continue;
      }
      lines.push(line);
      groupUsed += line.length + 2;
    }
    if (lines.length > 0) {
      sections.push(`${header}\n${lines.join('\n')}`);
      used += groupUsed + header.length + 2;
    }
  }

  if (sections.length === 0) {
    return { context: '', items: [], truncated };
  }
  return { context: sections.join('\n\n'), items: eligible, truncated };
}
