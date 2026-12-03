import type { CostSummary } from '@/types/cost';
import type { MemoryEntry } from '@/types/memory';

const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * 明确的演示记忆。仅在内存中，重启后回到这份种子数据。
 * P5 接入 SQLite 后由 memories 表替换。
 */
export function createDemoMemories(nowMs: number = Date.now()): MemoryEntry[] {
  return [
    {
      id: 'mem_demo_profile',
      content: '我使用 iPhone 14 Pro，日常开发环境是 Windows 10 与 Node.js。',
      category: 'profile',
      createdAt: nowMs - 6 * DAY_MS,
      updatedAt: nowMs - 6 * DAY_MS,
    },
    {
      id: 'mem_demo_preference',
      content: '偏好 Apple 原生风格：克制、留白、少装饰，不喜欢的界面不要用渐变。',
      category: 'preference',
      createdAt: nowMs - 4 * DAY_MS,
      updatedAt: nowMs - 4 * DAY_MS,
    },
    {
      id: 'mem_demo_project',
      content: 'JarvisAI 是个人自用的本地优先 iOS AI 助手，当前处于 P1 阶段。',
      category: 'project',
      createdAt: nowMs - 2 * DAY_MS,
      updatedAt: nowMs - 2 * DAY_MS,
    },
    {
      id: 'mem_demo_work',
      content: '每周一上午整理本周计划，周五下午回顾完成情况。',
      category: 'work',
      createdAt: nowMs - DAY_MS,
      updatedAt: nowMs - DAY_MS,
    },
  ];
}

/**
 * 成本页演示数据。所有金额使用 MicroCny 整数，界面上明确标注“演示数据”，
 * 不得当作真实账单或用于预算判断。
 */
export function createDemoCostSummary(nowMs: number = Date.now()): CostSummary {
  const now = new Date(nowMs);
  return {
    periodLabel: `${now.getFullYear()} 年 ${now.getMonth() + 1} 月`,
    budgetMicroCny: 100_000_000,
    spentMicroCny: 12_340_000,
    estimatedMicroCny: 1_230_000,
    requests: 47,
    inputTokens: 128_400,
    outputTokens: 32_800,
    modelUsage: [
      {
        modelName: 'DeepSeek Flash',
        requests: 26,
        inputTokens: 78_400,
        outputTokens: 18_200,
        costMicroCny: 6_200_000,
      },
      {
        modelName: 'GPT Mini',
        requests: 15,
        inputTokens: 36_000,
        outputTokens: 9_600,
        costMicroCny: 4_800_000,
      },
      {
        modelName: 'DeepSeek Pro',
        requests: 6,
        inputTokens: 14_000,
        outputTokens: 5_000,
        costMicroCny: 1_340_000,
      },
    ],
    records: [
      {
        id: 'cost_demo_1',
        createdAt: nowMs - 45 * 60 * 1000,
        modelName: 'DeepSeek Flash',
        inputTokens: 1_200,
        outputTokens: 380,
        costMicroCny: 23_400,
        isEstimated: true,
      },
      {
        id: 'cost_demo_2',
        createdAt: nowMs - 3 * 60 * 60 * 1000,
        modelName: 'GPT Mini',
        inputTokens: 860,
        outputTokens: 240,
        costMicroCny: 18_600,
        isEstimated: false,
      },
      {
        id: 'cost_demo_3',
        createdAt: nowMs - 8 * 60 * 60 * 1000,
        modelName: 'DeepSeek Pro',
        inputTokens: 2_400,
        outputTokens: 920,
        costMicroCny: 64_000,
        isEstimated: false,
      },
      {
        id: 'cost_demo_4',
        createdAt: nowMs - 26 * 60 * 60 * 1000,
        modelName: 'DeepSeek Flash',
        inputTokens: 640,
        outputTokens: 180,
        costMicroCny: 12_800,
        isEstimated: false,
      },
    ],
  };
}
