import { describe, expect, it } from '@jest/globals';
import {
  catalogGroups,
  CATALOG_BY_KEY,
  getCatalogEntry,
  presetModelToNewModel,
  presetPriceToNewPrice,
  serviceTypeLabel,
} from '@/services/providers/providerCatalog';

describe('Provider 预设目录', () => {
  it('订阅 / 按量 / 自定义分组完整', () => {
    const groups = catalogGroups();
    expect(groups.subscription.map((entry) => entry.key)).toEqual([
      'opencode_go',
    ]);
    expect(groups.payAsYouGo.map((entry) => entry.key)).toEqual([
      'openai',
      'deepseek',
      'glm',
      'kimi',
      'minimax',
      'qwen',
      'gemini',
      'anthropic',
      'xiaomi_mimo',
      'volcengine',
    ]);
    expect(groups.custom.map((entry) => entry.key)).toEqual([
      'custom_openai',
    ]);
    expect(serviceTypeLabel('subscription')).toBe('订阅服务');
    expect(serviceTypeLabel('pay_as_you_go')).toBe('按量付费');
    expect(serviceTypeLabel('custom')).toBe('自定义');
  });

  it('未验证服务商不预填端点与模型（诚实性约束）', () => {
    const opencode = CATALOG_BY_KEY['opencode_go']!;
    expect(opencode.verification).toBe('unverified');
    expect(opencode.baseUrl).toBeNull();
    expect(opencode.models).toHaveLength(0);

    const volcengine = CATALOG_BY_KEY['volcengine']!;
    // 方舟模型 ID 依赖用户控制台的推理接入点，不预填。
    expect(volcengine.models).toHaveLength(0);
  });

  it('官方兼容预设带地址与路径；所有模型均未在本机验证', () => {
    for (const entry of catalogGroups().payAsYouGo) {
      // 未验证 / 需用户填端点的预设不预填 URL 与模型（OpenCode Go、小米 MiMo、火山方舟）。
      if (entry.baseUrl === null || entry.verification === 'unverified') {
        continue;
      }
      expect(entry.baseUrl).toMatch(/^https:\/\//);
      expect(entry.chatCompletionsPath).toBe('/chat/completions');
      if (entry.models.length === 0) {
        // 方舟：模型 ID 是用户控制台的推理接入点，不预填。
        continue;
      }
      for (const model of entry.models) {
        expect(model.lastVerifiedAt).toBeNull();
        expect(model.modelId.length).toBeGreaterThan(0);
        expect(model.contextWindowTokens).toBeGreaterThan(0);
      }
    }
  });

  it('getCatalogEntry 对未知 key 返回 null', () => {
    expect(getCatalogEntry('does_not_exist')).toBeNull();
    expect(getCatalogEntry(null)).toBeNull();
    expect(getCatalogEntry('deepseek')?.displayName).toBe('DeepSeek 官方');
  });

  it('价格状态映射：已核实→official_page，参考价→imported，未知/零价→null', () => {
    const deepseek = CATALOG_BY_KEY['deepseek']!;
    const chat = deepseek.models.find((model) => model.modelId === 'deepseek-chat');
    expect(chat).toBeDefined();
    if (chat === undefined) {
      return;
    }
    const documented = presetPriceToNewPrice('mdl_1', chat);
    expect(documented?.sourceType).toBe('official_page');
    expect(documented?.currency).toBe('CNY');

    const glm = CATALOG_BY_KEY['glm']!;
    const glm45 = glm.models.find((model) => model.modelId === 'glm-4.5');
    expect(glm45).toBeDefined();
    if (glm45 !== undefined) {
      const unverified = presetPriceToNewPrice('mdl_2', glm45);
      expect(unverified?.sourceType).toBe('imported');
      expect(unverified?.sourceNote).toContain('未核实');
    }

    const flash = glm.models.find((model) => model.modelId === 'glm-4-flash');
    expect(flash?.price).toBeNull();
    if (flash !== undefined) {
      expect(presetPriceToNewPrice('mdl_3', flash)).toBeNull();
    }
  });

  it('目录模型转换为新建模型输入时夹取上限', () => {
    const gemini = CATALOG_BY_KEY['gemini']!;
    const pro = gemini.models[0];
    expect(pro).toBeDefined();
    if (pro === undefined) {
      return;
    }
    const input = presetModelToNewModel('prv_1', pro);
    expect(input.providerId).toBe('prv_1');
    expect(input.apiModelId).toBe(pro.modelId);
    expect(input.displayName).toBe(pro.displayName);
    expect(input.maxOutputTokens).toBeLessThanOrEqual(393216);
    expect(input.enabled).toBe(true);
  });
});
