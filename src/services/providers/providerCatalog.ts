import type {
  NewModelInput,
  NewPriceInput,
  PriceCurrency,
  ServiceType,
  VendorPreset,
} from '@/types/provider';

/**
 * Provider / 模型预设目录（T1.6.2）。
 *
 * 诚实性约束：
 * - `verification: 'official_compatible'` 只表示该厂商官方文档提供了
 *   OpenAI 兼容的 Chat Completions 接口；**不代表本机已验证**。
 * - 所有模型 `lastVerifiedAt` 均为 null（本阶段未发起任何真实请求），
 *   模型 ID 与价格可能随官方更新变化，UI 必须展示“请以官方文档为准”。
 * - 未核实的厂商（OpenCode Go、火山方舟接入点等）标为 `unverified`，
 *   不预填端点或模型，交由用户填写。
 * - 目录只是预设：保存后即为用户配置，可任意编辑/删除。
 */

export type CatalogVerification = 'official_compatible' | 'unverified';

export type CatalogPriceStatus =
  | 'documented'
  | 'unverified'
  | 'subscription'
  | 'unknown';

export interface PresetPrice {
  currency: PriceCurrency;
  inputPerMtok: number;
  outputPerMtok: number;
  cacheHitPerMtok: number | null;
  status: CatalogPriceStatus;
  note: string;
}

export interface PresetModel {
  modelId: string;
  displayName: string;
  /** 品牌 / 系列 / 中英文别名，供统一模糊搜索使用。 */
  aliases: readonly string[];
  contextWindowTokens: number;
  maxOutputTokens: number;
  supportsImages: boolean;
  supportsTools: boolean;
  /** 是否支持 reasoning 输出（能力提示，不等于路由策略）。 */
  reasoning: boolean;
  /** null = 价格未知，必须由用户填写后才能发起真实请求。 */
  price: PresetPrice | null;
  availabilityStatus: 'documented' | 'unverified';
  source: string;
  /** 本机最近一次实测时间；null = 未在本机验证。 */
  lastVerifiedAt: string | null;
}

export interface ProviderCatalogEntry {
  key: string;
  displayName: string;
  vendorLabel: string;
  /** 品牌/产品/模型系列别名，用于统一模糊搜索。 */
  aliases: readonly string[];
  serviceType: ServiceType;
  vendorPreset: VendorPreset;
  /** null = 不预填，必须由用户填写（如 OpenCode Go / 方舟接入点）。 */
  baseUrl: string | null;
  chatCompletionsPath: string;
  /** null = 不提供（或未确认）模型列表接口。 */
  modelsPath: string | null;
  /** 认证方式（当前协议仅支持 Bearer）。 */
  headerMode: 'bearer';
  verification: CatalogVerification;
  docUrl: string;
  note: string;
  models: PresetModel[];
}

const USD: PriceCurrency = 'USD';
const CNY: PriceCurrency = 'CNY';

function price(
  currency: PriceCurrency,
  inputPerMtok: number,
  outputPerMtok: number,
  cacheHitPerMtok: number | null,
  status: CatalogPriceStatus,
  note: string,
): PresetPrice {
  return { currency, inputPerMtok, outputPerMtok, cacheHitPerMtok, status, note };
}

function model(
  modelId: string,
  displayName: string,
  options: {
    ctx: number;
    maxOut: number;
    images?: boolean;
    tools?: boolean;
    reasoning?: boolean;
    price?: PresetPrice | null;
    availability?: PresetModel['availabilityStatus'];
    source: string;
    aliases?: readonly string[];
  },
): PresetModel {
  return {
    modelId,
    displayName,
    aliases: options.aliases ?? [],
    contextWindowTokens: options.ctx,
    maxOutputTokens: options.maxOut,
    supportsImages: options.images ?? false,
    supportsTools: options.tools ?? true,
    reasoning: options.reasoning ?? false,
    price: options.price ?? null,
    availabilityStatus: options.availability ?? 'documented',
    source: options.source,
    lastVerifiedAt: null,
  };
}

export const OPENCODE_GO_PRESET_KEY = 'opencode_go';
export const CUSTOM_OPENAI_PRESET_KEY = 'custom_openai';

export const PROVIDER_CATALOG: readonly ProviderCatalogEntry[] = [
  {
    key: OPENCODE_GO_PRESET_KEY,
    aliases: ['opencode', 'opencode go', 'opencode-go', '订阅', 'opencode订阅'],
    displayName: 'OpenCode Go',
    vendorLabel: '订阅服务',
    serviceType: 'subscription',
    vendorPreset: 'custom',
    baseUrl: null,
    chatCompletionsPath: '/chat/completions',
    modelsPath: null,
    headerMode: 'bearer',
    verification: 'unverified',
    docUrl: '',
    note: '订阅型服务，API 地址与模型以你的订阅控制台为准；本机未验证，不预填端点与模型。',
    models: [],
  },
  {
    key: 'openai',
    aliases: ['open ai', 'gpt', 'chatgpt', 'gpt-4o', 'gpt-4o-mini', 'openai官方'],
    displayName: 'OpenAI 官方',
    vendorLabel: 'OpenAI',
    serviceType: 'pay_as_you_go',
    vendorPreset: 'openai',
    baseUrl: 'https://api.openai.com/v1',
    chatCompletionsPath: '/chat/completions',
    modelsPath: '/models',
    headerMode: 'bearer',
    verification: 'official_compatible',
    docUrl: 'https://platform.openai.com/docs/api-reference',
    note: '官方 OpenAI 接口。模型与价格随官方更新，保存前请核对。',
    models: [
      model('gpt-4o', 'GPT-4o', {
        aliases: ['gpt', 'gpt4o', 'openai'],
        ctx: 128000,
        maxOut: 16384,
        images: true,
        price: price(USD, 2.5, 10, 1.25, 'documented', '官方标价，可能调整'),
        source: 'openai-docs',
      }),
      model('gpt-4o-mini', 'GPT-4o mini', {
        aliases: ['gpt', 'mini', 'openai'],
        ctx: 128000,
        maxOut: 16384,
        images: true,
        price: price(USD, 0.15, 0.6, 0.075, 'documented', '官方标价，可能调整'),
        source: 'openai-docs',
      }),
    ],
  },
  {
    key: 'deepseek',
    aliases: ['deep seek', '深度求索', 'ds', 'deepseek chat', 'deepseek reasoner'],
    displayName: 'DeepSeek 官方',
    vendorLabel: 'DeepSeek',
    serviceType: 'pay_as_you_go',
    vendorPreset: 'deepseek',
    baseUrl: 'https://api.deepseek.com',
    chatCompletionsPath: '/chat/completions',
    modelsPath: '/models',
    headerMode: 'bearer',
    verification: 'official_compatible',
    docUrl: 'https://api-docs.deepseek.com',
    note: 'deepseek-chat 是官方稳定别名，指向当前 V3 系列；deepseek-reasoner 为推理模型。',
    models: [
      model('deepseek-chat', 'DeepSeek Chat', {
        aliases: ['deepseek', 'deep seek', 'chat'],
        ctx: 131072,
        maxOut: 8192,
        price: price(CNY, 2, 8, 0.5, 'documented', '官方标准时段价，峰谷价另计'),
        source: 'deepseek-docs',
      }),
      model('deepseek-reasoner', 'DeepSeek Reasoner', {
        aliases: ['deepseek', 'deep seek', 'reasoner', '推理'],
        ctx: 131072,
        maxOut: 32768,
        reasoning: true,
        price: price(CNY, 4, 16, 1, 'documented', '官方标准时段价，峰谷价另计'),
        source: 'deepseek-docs',
      }),
    ],
  },
  {
    key: 'glm',
    aliases: ['zhipu', '智谱', '智谱清言', 'glm', 'chatglm', '清言'],
    displayName: '智谱 GLM 官方',
    vendorLabel: '智谱',
    serviceType: 'pay_as_you_go',
    vendorPreset: 'zhipu',
    baseUrl: 'https://open.bigmodel.cn/api/paas/v4',
    chatCompletionsPath: '/chat/completions',
    modelsPath: '/models',
    headerMode: 'bearer',
    verification: 'official_compatible',
    docUrl: 'https://open.bigmodel.cn/dev/api',
    note: '模型 ID 与价格请以智谱开放平台当前文档为准。',
    models: [
      model('glm-4.5', 'GLM-4.5', {
        aliases: ['glm', 'zhipu', '智谱', 'chatglm'],
        ctx: 131072,
        maxOut: 16384,
        reasoning: true,
        price: price(CNY, 4, 16, null, 'unverified', '参考价，未核实'),
        source: 'zhipu-docs',
      }),
      model('glm-4.5-air', 'GLM-4.5 Air', {
        aliases: ['glm', 'air', 'zhipu', '智谱'],
        ctx: 131072,
        maxOut: 16384,
        price: price(CNY, 0.8, 2, null, 'unverified', '参考价，未核实'),
        source: 'zhipu-docs',
      }),
      model('glm-4-flash', 'GLM-4 Flash', {
        ctx: 131072,
        maxOut: 16384,
        price: null,
        availability: 'unverified',
        source: 'zhipu-docs',
      }),
    ],
  },
  {
    key: 'kimi',
    aliases: ['moonshot', '月之暗面', 'kimi', 'kimi k2', 'moonshot-v1'],
    displayName: 'Kimi（Moonshot）',
    vendorLabel: 'Moonshot',
    serviceType: 'pay_as_you_go',
    vendorPreset: 'custom',
    baseUrl: 'https://api.moonshot.cn/v1',
    chatCompletionsPath: '/chat/completions',
    modelsPath: '/models',
    headerMode: 'bearer',
    verification: 'official_compatible',
    docUrl: 'https://platform.moonshot.cn/docs',
    note: '月之暗面官方接口；模型目录以平台当前文档为准。',
    models: [
      model('moonshot-v1-8k', 'Moonshot v1 8K', {
        ctx: 8192,
        maxOut: 4096,
        price: price(CNY, 12, 12, null, 'documented', '官方标价，可能调整'),
        source: 'moonshot-docs',
      }),
      model('moonshot-v1-32k', 'Moonshot v1 32K', {
        ctx: 32768,
        maxOut: 4096,
        price: price(CNY, 24, 24, null, 'documented', '官方标价，可能调整'),
        source: 'moonshot-docs',
      }),
      model('moonshot-v1-128k', 'Moonshot v1 128K', {
        ctx: 131072,
        maxOut: 4096,
        price: price(CNY, 60, 60, null, 'documented', '官方标价，可能调整'),
        source: 'moonshot-docs',
      }),
      model('kimi-k2', 'Kimi K2', {
        ctx: 131072,
        maxOut: 8192,
        price: price(CNY, 4, 16, null, 'unverified', '参考价，未核实'),
        availability: 'unverified',
        source: 'moonshot-docs',
      }),
    ],
  },
  {
    key: 'minimax',
    aliases: ['mini max', '海螺', 'abab', 'minimax text'],
    displayName: 'MiniMax 官方',
    vendorLabel: 'MiniMax',
    serviceType: 'pay_as_you_go',
    vendorPreset: 'custom',
    baseUrl: 'https://api.minimax.chat/v1',
    chatCompletionsPath: '/chat/completions',
    modelsPath: '/models',
    headerMode: 'bearer',
    verification: 'official_compatible',
    docUrl: 'https://platform.minimaxi.com/document',
    note: '模型价格因套餐而异，默认不预填；请按控制台填写。',
    models: [
      model('abab6.5s-chat', 'abab6.5s', {
        ctx: 8192,
        maxOut: 4096,
        price: null,
        availability: 'unverified',
        source: 'minimax-docs',
      }),
      model('MiniMax-Text-01', 'MiniMax-Text-01', {
        ctx: 1000000,
        maxOut: 8192,
        availability: 'unverified',
        price: null,
        source: 'minimax-docs',
      }),
    ],
  },
  {
    key: 'qwen',
    aliases: ['通义', '千问', '阿里云', 'aliyun', 'dashscope', 'qwen', '通义千问'],
    displayName: '通义千问（DashScope）',
    vendorLabel: '阿里云',
    serviceType: 'pay_as_you_go',
    vendorPreset: 'custom',
    baseUrl: 'https://dashscope.aliyuncs.com/compatible-mode/v1',
    chatCompletionsPath: '/chat/completions',
    modelsPath: '/models',
    headerMode: 'bearer',
    verification: 'official_compatible',
    docUrl: 'https://help.aliyun.com/zh/model-studio',
    note: '阿里云百炼 OpenAI 兼容模式；价格以百炼计费页为准。',
    models: [
      model('qwen-max', 'Qwen Max', {
        aliases: ['qwen', '通义', '千问', 'max'],
        ctx: 32768,
        maxOut: 8192,
        images: false,
        price: price(CNY, 2.4, 9.6, null, 'unverified', '参考价，未核实'),
        source: 'dashscope-docs',
      }),
      model('qwen-plus', 'Qwen Plus', {
        aliases: ['qwen', '通义', '千问', 'plus'],
        ctx: 131072,
        maxOut: 8192,
        price: price(CNY, 0.8, 2, null, 'unverified', '参考价，未核实'),
        source: 'dashscope-docs',
      }),
      model('qwen-turbo', 'Qwen Turbo', {
        ctx: 131072,
        maxOut: 8192,
        price: price(CNY, 0.3, 0.6, null, 'unverified', '参考价，未核实'),
        source: 'dashscope-docs',
      }),
    ],
  },
  {
    key: 'gemini',
    aliases: ['google', '谷歌', 'gemini', 'gemini flash', 'gemini pro'],
    displayName: 'Google Gemini',
    vendorLabel: 'Google',
    serviceType: 'pay_as_you_go',
    vendorPreset: 'custom',
    baseUrl: 'https://generativelanguage.googleapis.com/v1beta/openai',
    chatCompletionsPath: '/chat/completions',
    modelsPath: '/models',
    headerMode: 'bearer',
    verification: 'official_compatible',
    docUrl: 'https://ai.google.dev/gemini-api/docs/openai',
    note: 'Gemini 的 OpenAI 兼容端点；模型与价格以 Google 官方文档为准。',
    models: [
      model('gemini-2.5-pro', 'Gemini 2.5 Pro', {
        ctx: 1048576,
        maxOut: 65536,
        images: true,
        reasoning: true,
        price: price(USD, 1.25, 10, null, 'unverified', '参考价，未核实'),
        source: 'google-docs',
      }),
      model('gemini-2.5-flash', 'Gemini 2.5 Flash', {
        aliases: ['gemini', 'google', 'flash', '谷歌'],
        ctx: 1048576,
        maxOut: 65536,
        images: true,
        reasoning: true,
        price: price(USD, 0.3, 2.5, null, 'unverified', '参考价，未核实'),
        source: 'google-docs',
      }),
    ],
  },
  {
    key: 'anthropic',
    aliases: ['claude', '克劳德', 'anthropic', 'claude sonnet', 'claude opus'],
    displayName: 'Anthropic Claude',
    vendorLabel: 'Anthropic',
    serviceType: 'pay_as_you_go',
    vendorPreset: 'custom',
    baseUrl: 'https://api.anthropic.com/v1',
    chatCompletionsPath: '/chat/completions',
    modelsPath: '/models',
    headerMode: 'bearer',
    verification: 'official_compatible',
    docUrl: 'https://docs.anthropic.com/en/api/openai-sdk',
    note: '仅覆盖 Anthropic 的 OpenAI SDK 兼容端点；原生 Messages API 不支持。',
    models: [
      model('claude-sonnet-4-5', 'Claude Sonnet 4.5', {
        aliases: ['claude', 'anthropic', 'sonnet'],
        ctx: 200000,
        maxOut: 64000,
        images: true,
        reasoning: true,
        price: price(USD, 3, 15, null, 'unverified', '参考价，未核实'),
        source: 'anthropic-docs',
      }),
      model('claude-haiku-4-5', 'Claude Haiku 4.5', {
        ctx: 200000,
        maxOut: 64000,
        images: true,
        reasoning: true,
        price: price(USD, 1, 5, null, 'unverified', '参考价，未核实'),
        source: 'anthropic-docs',
      }),
      model('claude-opus-4-1', 'Claude Opus 4.1', {
        ctx: 200000,
        maxOut: 32000,
        images: true,
        reasoning: true,
        price: price(USD, 15, 75, null, 'unverified', '参考价，未核实'),
        source: 'anthropic-docs',
      }),
    ],
  },
  {
    key: 'xiaomi_mimo',
    displayName: '小米 MiMo',
    vendorLabel: '小米',
    aliases: ['xiaomi', '小米', 'mimo', 'xiaomi mimo', '小米 mimo', 'mimo-v2'],
    serviceType: 'pay_as_you_go',
    vendorPreset: 'custom',
    baseUrl: null,
    chatCompletionsPath: '/chat/completions',
    modelsPath: null,
    headerMode: 'bearer',
    verification: 'unverified',
    docUrl: '',
    note: '产品目录候选：本机尚未核验官方 API 端点/协议/价格；请按小米官方文档手动配置。',
    models: [
      model('mimo-v2-flash', 'MiMo V2 Flash', {
        aliases: ['xiaomi', '小米', 'mimo', '小米 mimo', 'xiaomi mimo'],
        ctx: 32768,
        maxOut: 4096,
        price: null,
        availability: 'unverified',
        source: 'unverified-user-editable-candidate',
      }),
    ],
  },
  {
    key: 'volcengine',
    aliases: ['volcengine', '火山', '火山方舟', '豆包', 'doubao', 'ark'],
    displayName: '火山引擎方舟',
    vendorLabel: '火山方舟',
    serviceType: 'pay_as_you_go',
    vendorPreset: 'custom',
    baseUrl: 'https://ark.cn-beijing.volces.com/api/v3',
    chatCompletionsPath: '/chat/completions',
    modelsPath: null,
    headerMode: 'bearer',
    verification: 'official_compatible',
    docUrl: 'https://www.volcengine.com/docs/82379',
    note: '方舟的模型 ID 是你在控制台创建的推理接入点 ID（ep-…），不预填；建议在高级设置手动添加模型并填写价格。',
    models: [],
  },
  {
    key: CUSTOM_OPENAI_PRESET_KEY,
    aliases: ['自定义', 'custom', 'openai compatible', '兼容接口', 'oneapi', 'newapi'],
    displayName: '自定义 OpenAI-compatible',
    vendorLabel: '自定义',
    serviceType: 'custom',
    vendorPreset: 'custom',
    baseUrl: null,
    chatCompletionsPath: '/chat/completions',
    modelsPath: null,
    headerMode: 'bearer',
    verification: 'unverified',
    docUrl: '',
    note: '任何兼容 Chat Completions 的网关/自建服务；地址、模型与价格都由你填写。',
    models: [],
  },
];

export const CATALOG_BY_KEY: Readonly<Record<string, ProviderCatalogEntry>> =
  Object.fromEntries(PROVIDER_CATALOG.map((entry) => [entry.key, entry]));

export function getCatalogEntry(
  key: string | null | undefined,
): ProviderCatalogEntry | null {
  if (key === null || key === undefined) {
    return null;
  }
  return CATALOG_BY_KEY[key] ?? null;
}

/**
 * OpenCode Go 判定只依据持久化的 Provider preset_key，
 * 不按显示名、Base URL 或模型 ID 猜测。
 */
export function isOpenCodeGoPreset(
  presetKey: string | null | undefined,
): boolean {
  return presetKey === OPENCODE_GO_PRESET_KEY;
}

export function catalogGroups(): {
  subscription: ProviderCatalogEntry[];
  payAsYouGo: ProviderCatalogEntry[];
  custom: ProviderCatalogEntry[];
} {
  return {
    subscription: PROVIDER_CATALOG.filter(
      (entry) => entry.serviceType === 'subscription',
    ),
    payAsYouGo: PROVIDER_CATALOG.filter(
      (entry) => entry.serviceType === 'pay_as_you_go',
    ),
    custom: PROVIDER_CATALOG.filter((entry) => entry.serviceType === 'custom'),
  };
}

export function serviceTypeLabel(serviceType: ServiceType): string {
  switch (serviceType) {
    case 'subscription':
      return '订阅服务';
    case 'pay_as_you_go':
      return '按量付费';
    default:
      return '自定义';
  }
}

/** 目录价格 → 可入库的价格输入；订阅/未知价格返回 null（不伪造 0 成本）。 */
export function presetPriceToNewPrice(
  modelId: string,
  preset: PresetModel,
): NewPriceInput | null {
  const price_ = preset.price;
  if (price_ === null) {
    return null;
  }
  if (price_.status === 'subscription' || price_.status === 'unknown') {
    return null;
  }
  if (price_.inputPerMtok <= 0 && price_.outputPerMtok <= 0) {
    return null;
  }
  return {
    modelId,
    currency: price_.currency,
    inputPerMtok: price_.inputPerMtok,
    outputPerMtok: price_.outputPerMtok,
    cacheHitPerMtok: price_.cacheHitPerMtok,
    cacheWritePerMtok: null,
    effectiveFrom: Date.now(),
    sourceType:
      price_.status === 'documented' ? 'official_page' : 'imported',
    sourceNote:
      price_.status === 'documented'
        ? `目录预设：${price_.note}`
        : `目录参考价（未核实）：${price_.note}`,
    priceSource: 'preset_catalog',
    priceStatus: price_.status === 'documented' ? 'verified' : 'third_party',
  };
}

/** 目录模型 → 新建模型输入。 */
export function presetModelToNewModel(
  providerId: string,
  preset: PresetModel,
): NewModelInput {
  return {
    providerId,
    apiModelId: preset.modelId,
    displayName: preset.displayName,
    roleTag: null,
    enabled: true,
    contextWindowTokens: preset.contextWindowTokens,
    maxOutputTokens: Math.min(preset.maxOutputTokens, 393216),
    maxTokensField: 'max_tokens',
    thinkingMode: 'omit',
    supportsTemperature: !preset.reasoning,
    supportsImages: preset.supportsImages,
    supportsTools: preset.supportsTools,
    reasoningOptions: preset.reasoning
      ? [{ type: 'toggle' as const }]
      : null,
    metadataSource: 'preset_catalog',
    metadataNote: `目录预设（${preset.source}），未在本机实测`,
    isUserModified: false,
    firstReplyDelayMs: 60000,
    idleTimeoutMs: 45000,
  };
}
