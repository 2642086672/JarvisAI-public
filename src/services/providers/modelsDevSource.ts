import type {
  MetadataStatus,
  ModelConfig,
  ProviderConfig,
  ReasoningOption,
} from '@/types/provider';

/**
 * models.dev 数据源（T1.8）。
 *
 * 已核实的结构（2026-11-10 抓取 API 响应确认）：
 *   { "<providerSlug>": { id, name, api, doc, models: {
 *       "<modelKey>": { id, name, family, attachment, reasoning,
 *         reasoning_options: [{type:'toggle'} | {type:'effort', values:[...]}],
 *         tool_call, limit:{context, output?, input?},
 *         cost:{input, output, cache_read?, cache_write?},
 *         canonical_model_id?, status? } } } }
 *
 * 注意：
 * - 数据源没有声明货币；数值按「每百万 token / USD」解释（registry 惯例），
 *   因此同步出来的价格一律标记 third_party，并要求调用方存在有效汇率。
 * - 不做 display_name 匹配；只用 Provider 映射 + API Model ID（含 canonical 后缀回退）。
 * - 未知/缺失价格保持 null，绝不按 0 处理。
 */

export interface ModelsDevModel {
  id: string;
  name: string;
  family: string | null;
  attachment: boolean;
  reasoning: boolean;
  reasoningOptions: readonly ReasoningOption[];
  toolCall: boolean;
  context: number | null;
  maxOutput: number | null;
  canonicalModelId: string | null;
  cost: {
    input: number;
    output: number;
    cacheRead: number | null;
    cacheWrite: number | null;
  } | null;
  status: string | null;
}

export interface ModelsDevProvider {
  slug: string;
  name: string;
  models: Map<string, ModelsDevModel>;
}

export type ModelsDevCatalog = Map<string, ModelsDevProvider>;

/** 我方 preset_key → models.dev provider slug 候选（按优先级）。 */
export const PRESET_TO_MODELS_DEV_SLUGS: Readonly<Record<string, readonly string[]>> = {
  openai: ['openai'],
  deepseek: ['deepseek'],
  anthropic: ['anthropic'],
  gemini: ['google', 'google-vertex', 'google-ai-studio'],
  glm: ['zhipuai', 'zhipu', 'bigmodel', 'glm'],
  kimi: ['moonshotai', 'moonshot', 'kimi'],
  minimax: ['minimax', 'minimaxi'],
  qwen: ['alibaba', 'dashscope', 'qwen', 'alibaba-cn'],
  volcengine: ['volcengine', 'bytedance', 'ark', 'doubao'],
  opencode_go: ['opencode-go', 'opencode', 'opencode_go'],
  xiaomi_mimo: ['xiaomi', 'mimo'],
};

function asRecord(value: unknown): Record<string, unknown> | null {
  return typeof value === 'object' && value !== null
    ? (value as Record<string, unknown>)
    : null;
}

function numberOrNull(value: unknown): number | null {
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : null;
}

function normalizeReasoningOptions(raw: unknown): ReasoningOption[] {
  if (!Array.isArray(raw)) {
    return [];
  }
  const options: ReasoningOption[] = [];
  for (const item of raw) {
    const record = asRecord(item);
    if (record === null) continue;
    const type = typeof record.type === 'string' ? record.type : '';
    if (type === 'toggle') {
      options.push({ type: 'toggle' });
    } else if (type === 'effort' && Array.isArray(record.values)) {
      options.push({
        type: 'effort',
        values: record.values.filter(
          (value): value is string => typeof value === 'string',
        ),
      });
    } else if (type.length > 0) {
      options.push({ type: 'other', raw: type });
    }
  }
  return options;
}

function parseCost(raw: unknown): ModelsDevModel['cost'] {
  const record = asRecord(raw);
  if (record === null) {
    return null;
  }
  const input = numberOrNull(record.input);
  const output = numberOrNull(record.output);
  if (input === null && output === null) {
    return null;
  }
  // 只有一端缺失时按另一端为基准不成立，直接视为不完整价格 → null。
  if (input === null || output === null) {
    return null;
  }
  return {
    input,
    output,
    cacheRead: numberOrNull(record.cache_read),
    cacheWrite: numberOrNull(record.cache_write),
  };
}

function parseModel(key: string, raw: unknown): ModelsDevModel | null {
  const record = asRecord(raw);
  if (record === null) {
    return null;
  }
  const id = typeof record.id === 'string' && record.id.length > 0 ? record.id : key;
  const name =
    typeof record.name === 'string' && record.name.length > 0 ? record.name : id;
  const modelType = typeof record.type === 'string' ? record.type : null;
  if (modelType === 'embedding') {
    // 嵌入模型不参与聊天元数据同步。
    return null;
  }
  const limit = asRecord(record.limit);
  return {
    id,
    name,
    family: typeof record.family === 'string' ? record.family : null,
    attachment: record.attachment === true,
    reasoning: record.reasoning === true,
    reasoningOptions: normalizeReasoningOptions(record.reasoning_options),
    toolCall: record.tool_call === true,
    context: numberOrNull(limit?.context),
    maxOutput: numberOrNull(limit?.output),
    canonicalModelId:
      typeof record.canonical_model_id === 'string'
        ? record.canonical_model_id
        : null,
    cost: parseCost(record.cost),
    status: typeof record.status === 'string' ? record.status : null,
  };
}

/** 宽容解析：未知字段忽略，结构不符的 provider/model 跳过。 */
export function parseModelsDevCatalog(raw: unknown): ModelsDevCatalog {
  const root = asRecord(raw);
  const catalog: ModelsDevCatalog = new Map();
  if (root === null) {
    return catalog;
  }
  for (const [slug, providerRaw] of Object.entries(root)) {
    const providerRecord = asRecord(providerRaw);
    if (providerRecord === null) continue;
    const modelsRaw = asRecord(providerRecord.models);
    if (modelsRaw === null) continue;
    const models = new Map<string, ModelsDevModel>();
    for (const [key, modelRaw] of Object.entries(modelsRaw)) {
      const model = parseModel(key, modelRaw);
      if (model !== null) {
        models.set(key, model);
      }
    }
    if (models.size === 0) continue;
    catalog.set(slug, {
      slug,
      name:
        typeof providerRecord.name === 'string' ? providerRecord.name : slug,
      models,
    });
  }
  return catalog;
}

export interface ModelsDevMatch {
  providerSlug: string;
  model: ModelsDevModel;
}

function normalizeModelId(value: string): string {
  return value
    .trim()
    .toLocaleLowerCase()
    .replace(/^models\//, '');
}

function canonicalTail(canonical: string): string {
  const parts = canonical.split('/');
  return normalizeModelId(parts[parts.length - 1] ?? canonical);
}

/**
 * 精确匹配：Provider 预设 → models.dev slug 候选 → 模型 ID 精确；
 * 次级回退 canonical_model_id 尾段；绝不按 display_name 匹配。
 */
export function matchModelsDevEntry(
  catalog: ModelsDevCatalog,
  provider: ProviderConfig,
  model: Pick<ModelConfig, 'apiModelId'>,
): ModelsDevMatch | null {
  const slugs = PRESET_TO_MODELS_DEV_SLUGS[provider.presetKey ?? ''] ?? [];
  const wanted = normalizeModelId(model.apiModelId);
  if (slugs.length === 0 || wanted.length === 0) {
    return null;
  }

  // 第一轮：key 或 id 精确匹配。
  for (const slug of slugs) {
    const providerEntry = catalog.get(slug);
    if (providerEntry === undefined) continue;
    for (const [key, entry] of providerEntry.models) {
      if (normalizeModelId(key) === wanted || normalizeModelId(entry.id) === wanted) {
        return { providerSlug: slug, model: entry };
      }
    }
  }

  // 第二轮：canonical_model_id 尾段匹配（如 opencode-go 的别名）。
  for (const slug of slugs) {
    const providerEntry = catalog.get(slug);
    if (providerEntry === undefined) continue;
    for (const [, entry] of providerEntry.models) {
      if (
        entry.canonicalModelId !== null &&
        canonicalTail(entry.canonicalModelId) === wanted
      ) {
        return { providerSlug: slug, model: entry };
      }
    }
  }
  return null;
}

export interface NormalizedMetadata {
  displayName: string | null;
  contextWindowTokens: number | null;
  maxOutputTokens: number | null;
  supportsImages: boolean;
  supportsTools: boolean;
  reasoningOptions: readonly ReasoningOption[];
  price: {
    currency: 'USD';
    inputPerMtok: number;
    outputPerMtok: number;
    cacheHitPerMtok: number | null;
    cacheWritePerMtok: number | null;
    status: MetadataStatus;
  } | null;
  sourceSlug: string;
}

/** 把数据源条目规范化为可落库字段（不做任何写入判断）。 */
export function normalizeModelsDevMetadata(
  match: ModelsDevMatch,
): NormalizedMetadata {
  const model = match.model;
  return {
    displayName: model.name.length > 0 ? model.name : null,
    contextWindowTokens: model.context,
    maxOutputTokens: model.maxOutput,
    supportsImages: model.attachment,
    supportsTools: model.toolCall,
    reasoningOptions: model.reasoningOptions,
    price:
      model.cost === null
        ? null
        : {
            currency: 'USD',
            inputPerMtok: model.cost.input,
            outputPerMtok: model.cost.output,
            cacheHitPerMtok: model.cost.cacheRead,
            cacheWritePerMtok: model.cost.cacheWrite,
            status: 'third_party',
          },
    sourceSlug: match.providerSlug,
  };
}
