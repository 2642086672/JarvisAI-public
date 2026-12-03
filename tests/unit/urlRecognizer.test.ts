import { describe, expect, it } from '@jest/globals';
import { recognizeProviderUrl } from '@/services/providers/urlRecognizer';

describe('API Base URL 识别', () => {
  const officialCases: Array<[string, string]> = [
    ['https://api.openai.com/v1', 'openai'],
    ['https://api.deepseek.com', 'deepseek'],
    ['https://open.bigmodel.cn/api/paas/v4', 'glm'],
    ['https://api.moonshot.cn/v1', 'kimi'],
    ['https://api.minimax.chat/v1', 'minimax'],
    ['https://dashscope.aliyuncs.com/compatible-mode/v1', 'qwen'],
    ['https://generativelanguage.googleapis.com/v1beta/openai', 'gemini'],
    ['https://api.anthropic.com/v1', 'anthropic'],
    ['https://ark.cn-beijing.volces.com/api/v3', 'volcengine'],
  ];

  it.each(officialCases)('识别官方域名 %s → %s', (url, key) => {
    const result = recognizeProviderUrl(url);
    expect(result.status).toBe('recognized');
    expect(result.candidates[0]?.presetKey).toBe(key);
    expect(result.isLocalOrProxy).toBe(false);
    expect(result.hostname).not.toBeNull();
  });

  it('缺少 scheme 的官方地址也能识别', () => {
    const result = recognizeProviderUrl('api.deepseek.com');
    expect(result.status).toBe('recognized');
    expect(result.normalizedUrl).toBe('https://api.deepseek.com');
  });

  it('品牌镜像域名只给“可能识别”，不认定为官方', () => {
    const result = recognizeProviderUrl('https://api.openai-proxy.example.com/v1');
    expect(result.status).toBe('possible');
    expect(result.candidates[0]?.presetKey).toBe('openai');
    expect(result.notes.join(' ')).toContain('代理');
  });

  it('官方域名的仿冒后缀不会误判为官方', () => {
    const result = recognizeProviderUrl('https://api.openai.com.evil.example/v1');
    expect(result.status).toBe('possible');
  });

  it('本机 / 内网地址按自定义处理', () => {
    for (const url of [
      'http://localhost:8080/v1',
      'http://127.0.0.1:3000/v1',
      'http://192.168.1.50:8080/v1',
      'http://10.0.0.8/v1',
      'http://mac-mini.local/v1',
    ]) {
      const result = recognizeProviderUrl(url);
      expect(result.status).toBe('unrecognized');
      expect(result.isLocalOrProxy).toBe(true);
      expect(result.candidates[0]?.presetKey).toBe('custom_openai');
    }
  });

  it('代理 / 网关特征地址按自定义处理', () => {
    const result = recognizeProviderUrl('https://ai-gateway.example.com/v1');
    expect(result.status).toBe('unrecognized');
    expect(result.isLocalOrProxy).toBe(true);
    expect(result.notes.join(' ')).toContain('代理');
  });

  it('完全未知域名 → 自定义预设，建议手动填写', () => {
    const result = recognizeProviderUrl('https://llm.corp.example/v1');
    expect(result.status).toBe('unrecognized');
    expect(result.isLocalOrProxy).toBe(false);
    expect(result.candidates[0]?.presetKey).toBe('custom_openai');
  });

  it('非法输入返回未识别且 hostname 为空', () => {
    const result = recognizeProviderUrl('not a url %%');
    expect(result.status).toBe('unrecognized');
    expect(result.hostname).toBeNull();
  });

  it('识别结果不包含任何密钥内容（只处理 URL）', () => {
    const result = recognizeProviderUrl('https://api.deepseek.com?key=sk-test-should-not-appear');
    const serialized = JSON.stringify(result);
    // 查询串可能被保留在 normalizedUrl，但识别结果结构本身不新增密钥字段。
    expect(Object.keys(result).sort()).toEqual(
      [
        'candidates',
        'hostname',
        'isLocalOrProxy',
        'normalizedUrl',
        'notes',
        'status',
      ].sort(),
    );
    expect(result.candidates.every((item) => !('bearerKey' in item))).toBe(true);
    expect(serialized.includes('bearerKey')).toBe(false);
  });
});
