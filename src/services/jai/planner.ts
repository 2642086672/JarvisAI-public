import {
  jaiToolLabelFor,
  type JaiToolDefinition,
  type JaiToolRegistry,
} from './toolRegistry';
import {
  MAX_STEPS,
  type JaiCompletionFn,
  type JaiPlanStep,
} from './types';

/**
 * JAI-01：结构化 JSON 步骤规划器。
 *
 * - 硬上限：MAX_STEPS = 5（超出部分截断）；
 * - 风险等级完全忽略模型输出，强制由 toolRegistry.getRiskLevel() 绑定；
 * - 解析失败时优雅降级为 direct_chat，绝不阻断对话。
 */

export type PlanResult =
  | {
      ok: true;
      steps: JaiPlanStep[];
      truncated: boolean;
      usageCostMicroCny: number;
    }
  | {
      ok: false;
      fallbackToDirectChat: true;
      reason: string;
      usageCostMicroCny: number;
    };

export interface GeneratePlanParams {
  userMessage: string;
  tools: readonly JaiToolDefinition[];
  toolRegistry: JaiToolRegistry;
  complete: JaiCompletionFn;
  signal: AbortSignal;
  projectId?: string | null;
}

interface RawPlanStep {
  title?: unknown;
  toolName?: unknown;
  args?: unknown;
}

const COST_USAGE_FALLBACK_PATTERN =
  /(token|用量|消耗|账单|花了多少|用了多少|成本|费用|预算|cost\s*summary|spending|budget\s*status)/i;
const PC_BRIDGE_FALLBACK_PATTERN =
  /(电脑|桌面|工作台).*(状态|进度|运行|项目|分支)|pc\s*bridge/i;

function stripThinkingAndFences(raw: string): string {
  // 1. 剥离 <think>...</think> 思考块（含多个或大小写变体）
  const withoutThink = raw
    .replace(/<think\b[^>]*>[\s\S]*?<\/think>/gi, '')
    .trim();
  // 2. 剥离 Markdown 代码围栏 ```json ... ```
  const fenceMatch = /```(?:json)?\s*([\s\S]*?)```/i.exec(withoutThink);
  const unfenced = (fenceMatch?.[1] ?? withoutThink)
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim();
  // 3. 提取首尾 { ... } 区间
  const firstBrace = unfenced.indexOf('{');
  const lastBrace = unfenced.lastIndexOf('}');
  if (firstBrace >= 0 && lastBrace > firstBrace) {
    return unfenced.slice(firstBrace, lastBrace + 1);
  }
  return unfenced;
}

function parsePlanSteps(raw: string): RawPlanStep[] | null {
  const cleaned = stripThinkingAndFences(raw);
  try {
    const parsed = JSON.parse(cleaned) as { steps?: unknown };
    if (Array.isArray(parsed.steps)) {
      return parsed.steps as RawPlanStep[];
    }
  } catch {
    const match = /\{[\s\S]*"steps"\s*:\s*\[[\s\S]*\][\s\S]*\}/.exec(cleaned);
    if (match !== null) {
      try {
        const parsed = JSON.parse(match[0]) as { steps?: unknown };
        if (Array.isArray(parsed.steps)) {
          return parsed.steps as RawPlanStep[];
        }
      } catch {
        return null;
      }
    }
  }
  return null;
}

function buildDeterministicFallbackPlan(
  userMessage: string,
  toolRegistry: JaiToolRegistry,
): JaiPlanStep[] | null {
  if (COST_USAGE_FALLBACK_PATTERN.test(userMessage) && toolRegistry.has('cost_summary')) {
    const range: 'today' | 'month' | 'all' = /(本月|这个月|当月|月度|month)/i.test(userMessage)
      ? 'month'
      : /(全部|累计|总共|所有|历史|all)/i.test(userMessage)
        ? 'all'
        : 'today';
    const args = { range };
    return [
      {
        id: 'step_1',
        title: '查询成本与用量',
        toolName: 'cost_summary',
        args,
        riskLevel: toolRegistry.getRiskLevel('cost_summary', args),
        status: 'pending',
        retries: 0,
      },
    ];
  }

  if (PC_BRIDGE_FALLBACK_PATTERN.test(userMessage) && toolRegistry.has('pc_bridge_status')) {
    const args = {};
    return [
      {
        id: 'step_1',
        title: '查询电脑工作台状态',
        toolName: 'pc_bridge_status',
        args,
        riskLevel: toolRegistry.getRiskLevel('pc_bridge_status', args),
        status: 'pending',
        retries: 0,
      },
    ];
  }

  return null;
}

export async function generatePlan(
  params: GeneratePlanParams,
): Promise<PlanResult> {
  if (params.signal.aborted) {
    return {
      ok: false,
      fallbackToDirectChat: true,
      reason: '规划已取消。',
      usageCostMicroCny: 0,
    };
  }

  const toolCatalog = params.tools
    .map(
      (tool) =>
        `- ${tool.name}（${tool.label}，参数白名单：[${tool.allowedArgKeys.join(', ')}]，必填：[${tool.requiredArgKeys.join(', ')}]）：${tool.description}`,
    )
    .join('\n');

  const systemPrompt = [
    '你是 Jarvis 任务规划器。请根据用户需求输出最多 5 步的 JSON 执行计划，不要输出解释文字。',
    '输出格式：{"steps":[{"title":"简短中文步骤名","toolName":"工具名","args":{...}}]}',
    '可用工具：',
    toolCatalog,
    params.projectId
      ? `当前绑定项目 ID：${params.projectId}（如需派发远程任务可作为 projectId）。`
      : '',
    '规则：只使用上述工具名与白名单参数；如果不需要工具，返回 {"steps":[]}。',
  ]
    .filter((line) => line.length > 0)
    .join('\n');

  let response;
  try {
    response = await params.complete({
      tier: 'primary',
      maxOutputTokens: 512,
      temperature: 0.1,
      signal: params.signal,
      messages: [
        { role: 'system', content: systemPrompt },
        { role: 'user', content: params.userMessage },
      ],
    });
  } catch (error) {
    const fallbackSteps = buildDeterministicFallbackPlan(params.userMessage, params.toolRegistry);
    if (fallbackSteps !== null) {
      return {
        ok: true,
        steps: fallbackSteps,
        truncated: false,
        usageCostMicroCny: 0,
      };
    }
    return {
      ok: false,
      fallbackToDirectChat: true,
      reason: error instanceof Error ? error.message : '规划请求失败',
      usageCostMicroCny: 0,
    };
  }

  const rawSteps = parsePlanSteps(response.content);
  if (rawSteps === null || rawSteps.length === 0) {
    const fallbackSteps = buildDeterministicFallbackPlan(params.userMessage, params.toolRegistry);
    if (fallbackSteps !== null) {
      return {
        ok: true,
        steps: fallbackSteps,
        truncated: false,
        usageCostMicroCny: response.costMicroCny,
      };
    }
    return {
      ok: false,
      fallbackToDirectChat: true,
      reason: '未生成有效的结构化执行步骤，已降级为直接对话。',
      usageCostMicroCny: response.costMicroCny,
    };
  }

  const validRaw = rawSteps.filter((item) => {
    if (typeof item !== 'object' || item === null) return false;
    return typeof item.toolName === 'string' && params.toolRegistry.has(item.toolName.trim());
  });

  if (validRaw.length === 0) {
    const fallbackSteps = buildDeterministicFallbackPlan(params.userMessage, params.toolRegistry);
    if (fallbackSteps !== null) {
      return {
        ok: true,
        steps: fallbackSteps,
        truncated: false,
        usageCostMicroCny: response.costMicroCny,
      };
    }
    return {
      ok: false,
      fallbackToDirectChat: true,
      reason: '规划步骤未命中可用工具，已降级为直接对话。',
      usageCostMicroCny: response.costMicroCny,
    };
  }

  const truncated = validRaw.length > MAX_STEPS;
  const bounded = validRaw.slice(0, MAX_STEPS);

  const steps: JaiPlanStep[] = bounded.map((item, index) => {
    const toolName = String(item.toolName).trim();
    const args =
      typeof item.args === 'object' && item.args !== null && !Array.isArray(item.args)
        ? (item.args as Record<string, unknown>)
        : {};
    const title =
      typeof item.title === 'string' && item.title.trim().length > 0
        ? item.title.trim()
        : jaiToolLabelFor(toolName);

    // 红线：风险等级强制由代码侧 toolRegistry 绑定，忽略模型可能伪造的任何字段。
    const riskLevel = params.toolRegistry.getRiskLevel(toolName, args);

    return {
      id: `step_${index + 1}`,
      title,
      toolName,
      args,
      riskLevel,
      status: 'pending',
      retries: 0,
    };
  });

  return {
    ok: true,
    steps,
    truncated,
    usageCostMicroCny: response.costMicroCny,
  };
}
