import type { NewProviderInput, VendorPreset } from '@/types/provider';

/**
 * 官方 API 预设（指令第六节）。
 *
 * 规则：
 * - 预设只用于辅助填写表单，用户可以完整编辑，不做任何硬编码锁定；
 * - 模型 ID 一律不预填：以各厂商当前官方文档为准，由用户填入；
 * - 不猜测端点：Base URL 与路径均为各厂商公开文档中的官方地址，
 *   且写入 Provider 配置后就以用户保存的值为准。
 */

export interface ProviderPreset {
  vendorPreset: VendorPreset;
  defaultName: string;
  baseUrl: string;
  chatCompletionsPath: string;
  modelsPath: string;
  /** 表单提示：告诉用户模型 ID 应该去哪里核对。 */
  modelHint: string;
}

export const PROVIDER_PRESETS: Record<VendorPreset, ProviderPreset> = {
  deepseek: {
    vendorPreset: 'deepseek',
    defaultName: 'DeepSeek 官方',
    baseUrl: 'https://api.deepseek.com',
    chatCompletionsPath: '/chat/completions',
    modelsPath: '/models',
    modelHint:
      '以 DeepSeek 官方文档当前模型列表为准（如 deepseek-chat 为官方稳定别名）；不要沿用已退役的旧模型 ID。',
  },
  openai: {
    vendorPreset: 'openai',
    defaultName: 'OpenAI 官方',
    baseUrl: 'https://api.openai.com/v1',
    chatCompletionsPath: '/chat/completions',
    modelsPath: '/models',
    modelHint: '以 OpenAI 官方文档当前 Chat Completions 模型列表为准。',
  },
  zhipu: {
    vendorPreset: 'zhipu',
    defaultName: '智谱 GLM 官方',
    baseUrl: 'https://open.bigmodel.cn/api/paas/v4',
    chatCompletionsPath: '/chat/completions',
    modelsPath: '/models',
    modelHint: '以智谱开放平台当前官方文档的模型列表为准。',
  },
  custom: {
    vendorPreset: 'custom',
    defaultName: '自定义 OpenAI-compatible',
    baseUrl: 'https://',
    chatCompletionsPath: '/chat/completions',
    modelsPath: '/models',
    modelHint:
      '自定义服务商：Base URL、路径与模型 ID 均以该服务商的 OpenAI-compatible 文档为准。',
  },
};

/** 供新增表单使用的可编辑初始配置（模型与价格由用户后续录入）。 */
export function makePresetDefaults(preset: VendorPreset): NewProviderInput {
  const source = PROVIDER_PRESETS[preset];
  return {
    name: source.defaultName,
    vendorPreset: source.vendorPreset,
    baseUrl: source.baseUrl,
    chatCompletionsPath: source.chatCompletionsPath,
    modelsPath: source.modelsPath,
    enabled: true,
    allowInsecureHttp: false,
  };
}

export const VENDOR_PRESET_LABELS: Record<VendorPreset, string> = {
  deepseek: 'DeepSeek',
  openai: 'OpenAI',
  zhipu: '智谱 GLM',
  custom: '自定义',
};
