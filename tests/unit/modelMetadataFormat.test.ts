import { describe, expect, it } from '@jest/globals';
import {
  formatContextWindow,
  formatModelMetaLine,
  formatReasoningOptions,
  metadataStatusLabel,
  priceStatusLabel,
} from '@/utils/modelMetadataFormat';
import type { ModelConfig, PriceEntry } from '@/types/provider';

const model: ModelConfig = {
  id: 'mdl_1',
  providerId: 'prv_1',
  apiModelId: 'deepseek-reasoner',
  displayName: 'DeepSeek Reasoner',
  roleTag: null,
  enabled: true,
  contextWindowTokens: 131072,
  maxOutputTokens: 65536,
  maxTokensField: 'max_tokens',
  thinkingMode: 'omit',
  supportsTemperature: true,
  supportsImages: false,
  supportsTools: true,
  reasoningOptions: [{ type: 'effort', values: ['low', 'high', 'max'] }],
  defaultThinkingLevel: null,
  metadataSource: 'models.dev:deepseek',
  metadataUpdatedAt: 1,
  metadataVerifiedAt: null,
  contextStatus: 'third_party',
  reasoningStatus: 'third_party',
  isUserModified: false,
  metadataNote: null,
  firstReplyDelayMs: 60000,
  idleTimeoutMs: 45000,
  createdAt: 1,
  updatedAt: 1,
};

const price: PriceEntry = {
  id: 'price_1',
  modelId: 'mdl_1',
  timeBand: 'all_day',
  currency: 'USD',
  inputPerMtok: 0.28,
  outputPerMtok: 0.42,
  cacheHitPerMtok: null,
  cacheWritePerMtok: null,
  effectiveFrom: 1,
  sourceType: 'imported',
  sourceNote: null,
  priceSource: 'models.dev:deepseek',
  priceStatus: 'third_party',
  createdAt: 1,
};

describe('模型元数据展示', () => {
  it('上下文格式化', () => {
    expect(formatContextWindow(131072)).toBe('128K');
    expect(formatContextWindow(1048576)).toBe('1M');
    expect(formatContextWindow(0)).toBe('未知');
  });

  it('推理等级只展示数据源给出的真实标度', () => {
    expect(formatReasoningOptions(model.reasoningOptions)).toBe(
      '推理标度 low/high/max',
    );
    expect(formatReasoningOptions([{ type: 'toggle' }])).toBe('推理开关');
    expect(formatReasoningOptions(null)).toBeNull();
  });

  it('价格状态与未知价格文案', () => {
    expect(priceStatusLabel('verified')).toBe('价格已核实');
    expect(priceStatusLabel('third_party')).toBe('第三方价格');
    expect(priceStatusLabel(null)).toBe('价格待配置');
    expect(metadataStatusLabel('user_defined')).toBe('用户定义');
  });

  it('模型次行摘要包含 API ID / 限额 / 价格状态 / 推理标度', () => {
    const line = formatModelMetaLine(model, price);
    expect(line).toContain('deepseek-reasoner');
    expect(line).toContain('128K / 64K');
    expect(line).toContain('第三方价格');
    expect(line).toContain('推理标度 low/high/max');
  });

  it('无价格时明确显示待配置而不是 0 成本', () => {
    expect(formatModelMetaLine(model, null)).toContain('价格待配置');
  });
});
