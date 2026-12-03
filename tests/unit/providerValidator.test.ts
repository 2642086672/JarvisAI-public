import { describe, expect, it } from '@jest/globals';

const {
  validateProviderConfig,
  validateModelConfig,
  preflightConnection,
  isValidHttpUrl,
} = require('@/services/providers/providerValidator') as typeof import('@/services/providers/providerValidator');
const {
  PROVIDER_PRESETS,
  makePresetDefaults,
} = require('@/services/providers/presets') as typeof import('@/services/providers/presets');

describe('Provider 配置校验', () => {
  const validBase = {
    name: 'DeepSeek 官方',
    baseUrl: 'https://api.deepseek.com',
    chatCompletionsPath: '/chat/completions',
    allowInsecureHttp: false,
  };

  it('合法 HTTPS 配置通过', () => {
    expect(validateProviderConfig(validBase)).toEqual([]);
  });

  it('空名称被拒绝', () => {
    const issues = validateProviderConfig({ ...validBase, name: '  ' });
    expect(issues.some((issue: { field: string }) => issue.field === 'name')).toBe(true);
  });

  it('Base URL 非法 / 缺协议被拒绝', () => {
    for (const bad of ['', 'api.example.com', 'ftp://x', 'https://a b']) {
      const issues = validateProviderConfig({ ...validBase, baseUrl: bad });
      expect(issues.some((issue: { field: string }) => issue.field === 'baseUrl')).toBe(
        true,
      );
    }
  });

  it('http:// 默认拒绝，显式 allowInsecureHttp 才放行', () => {
    const httpUrl = 'http://127.0.0.1:8080/v1';
    expect(
      validateProviderConfig({ ...validBase, baseUrl: httpUrl, allowInsecureHttp: false }),
    ).toHaveLength(1);
    expect(
      validateProviderConfig({ ...validBase, baseUrl: httpUrl, allowInsecureHttp: true }),
    ).toEqual([]);
  });

  it('Chat 路径必须以 / 开头', () => {
    const issues = validateProviderConfig({
      ...validBase,
      chatCompletionsPath: 'chat/completions',
    });
    expect(issues.some((issue: { field: string }) => issue.field === 'chatCompletionsPath')).toBe(
      true,
    );
  });

  it('isValidHttpUrl 拒绝带用户名密码的 URL', () => {
    const result = isValidHttpUrl('https://user:pass@example.com');
    expect(result.ok).toBe(false);
  });
});

describe('模型配置校验', () => {
  it('空 API Model ID / 展示名被拒绝', () => {
    const issues = validateModelConfig({
      apiModelId: '',
      displayName: '',
      contextWindowTokens: 32768,
      maxOutputTokens: 2048,
    });
    expect(
      issues.some((issue: { field: string }) => issue.field === 'apiModelId'),
    ).toBe(true);
    expect(
      issues.some((issue: { field: string }) => issue.field === 'displayName'),
    ).toBe(true);
  });

  it('非法 token 数被拒绝', () => {
    const issues = validateModelConfig({
      apiModelId: 'm',
      displayName: 'm',
      contextWindowTokens: 0,
      maxOutputTokens: -1,
    });
    expect(issues).toHaveLength(2);
  });
});

describe('连接测试前置检查', () => {
  const basePreflight = {
    hasName: true,
    hasBaseUrl: true,
    hasChatPath: true,
    hasKeySaved: true,
    hasModelId: true,
    baseUrlIsHttps: true,
    allowInsecureHttp: false,
    hasPrice: true,
  };

  it('完整配置通过', () => {
    expect(preflightConnection(basePreflight)).toEqual({ ok: true });
  });

  it('缺 Key / 缺价格 / 非 HTTPS 各自返回对应字段问题且不发请求', () => {
    expect(preflightConnection({ ...basePreflight, hasKeySaved: false })).toEqual({
      ok: false,
      field: 'apiKey',
      message: expect.stringContaining('API Key'),
    });
    expect(preflightConnection({ ...basePreflight, hasPrice: false })).toEqual({
      ok: false,
      field: 'price',
      message: expect.stringContaining('价格'),
    });
    expect(
      preflightConnection({ ...basePreflight, baseUrlIsHttps: false }),
    ).toEqual({
      ok: false,
      field: 'baseUrl',
      message: expect.stringContaining('HTTPS'),
    });
  });

  it('HTTP 特例在 allowInsecureHttp 下放行', () => {
    expect(
      preflightConnection({
        ...basePreflight,
        baseUrlIsHttps: false,
        allowInsecureHttp: true,
      }),
    ).toEqual({ ok: true });
  });
});

describe('官方预设（全部可编辑）', () => {
  it('三个官方预设 + 自定义都存在且 Base URL 为官方端点', () => {
    expect(PROVIDER_PRESETS.deepseek.baseUrl).toBe('https://api.deepseek.com');
    expect(PROVIDER_PRESETS.openai.baseUrl).toBe('https://api.openai.com/v1');
    expect(PROVIDER_PRESETS.zhipu.baseUrl).toBe(
      'https://open.bigmodel.cn/api/paas/v4',
    );
    expect(PROVIDER_PRESETS.custom.baseUrl).toBe('https://');
  });

  it('预设只提供表单初始值，模型 ID 一律不预填', () => {
    for (const preset of ['deepseek', 'openai', 'zhipu'] as const) {
      const defaults = makePresetDefaults(preset);
      expect(defaults.enabled).toBe(true);
      expect(defaults.allowInsecureHttp).toBe(false);
      expect(Object.values(PROVIDER_PRESETS[preset]).join(' ')).toContain('官方');
      expect(PROVIDER_PRESETS[preset].modelHint).toContain('官方');
    }
    // 自定义预设没有“官方”字样，但同样只填初始格式（不锁定内容）。
    const custom = makePresetDefaults('custom');
    expect(custom.baseUrl).toBe('https://');
    expect(PROVIDER_PRESETS.custom.modelHint).toContain('自定义');
  });
});
