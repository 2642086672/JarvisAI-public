const { describe, expect, it } = require('@jest/globals');
const http = require('node:http');
const https = require('node:https');
const { JmeClient } = require('@/services/jme/jmeClient');

/**
 * JME 真实 HTTP 集成测试（JME-6）。
 *
 * jest-expo 会替换全局 fetch，因此这里用 Node 的 http/https 直接发起真实
 * 请求，通过 JmeClient 的 fetchImpl 注入。Token 只从环境变量读取。
 *
 * 环境变量：
 *   JME_TEST_BASE_URL  默认 http://127.0.0.1:8777
 *   JME_TEST_TOKEN      JME API Token（未设置时整组跳过）
 */

const BASE = process.env.JME_TEST_BASE_URL ?? 'http://127.0.0.1:8777';
const TOKEN = process.env.JME_TEST_TOKEN ?? '';

function nodeFetch(url, init = {}) {
  const parsed = new URL(url);
  const lib = parsed.protocol === 'https:' ? https : http;
  const headers = {};
  for (const [key, value] of Object.entries(init.headers ?? {})) {
    headers[key] = value;
  }
  const body = init.body === undefined ? undefined : String(init.body);
  return new Promise((resolve, reject) => {
    const request = lib.request(
      {
        hostname: parsed.hostname,
        port: parsed.port || (parsed.protocol === 'https:' ? 443 : 80),
        path: `${parsed.pathname}${parsed.search}`,
        method: init.method ?? 'GET',
        headers,
      },
      (response) => {
        const chunks = [];
        response.on('data', (chunk) => chunks.push(chunk));
        response.on('end', () => {
          const text = Buffer.concat(chunks).toString('utf8');
          const status = response.statusCode ?? 0;
          resolve({
            ok: status >= 200 && status < 300,
            status,
            headers: new Headers(),
            text: async () => text,
            json: async () => JSON.parse(text),
          });
        });
      },
    );
    request.on('error', reject);
    if (body !== undefined) {
      request.write(body);
    }
    request.end();
  });
}

const itIfServer = TOKEN.length > 0 ? it : it.skip;

describe('JME real HTTP integration', () => {
  itIfServer('health reports schema v5', async () => {
    const client = new JmeClient({ baseUrl: BASE, timeoutMs: 5000, fetchImpl: nodeFetch });
    const health = await client.health(TOKEN);
    expect(health.schema_version).toBe(5);
    expect(health.database_connected).toBe(true);
  });

  itIfServer('hybrid search returns a list', async () => {
    const client = new JmeClient({ baseUrl: BASE, timeoutMs: 5000, fetchImpl: nodeFetch });
    const result = await client.searchMemories(TOKEN, '记忆', { limit: 5 });
    expect(Array.isArray(result.data)).toBe(true);
    expect(result.total).toBeGreaterThanOrEqual(0);
  });

  itIfServer('memory lifecycle create→archive→restore→delete', async () => {
    const client = new JmeClient({ baseUrl: BASE, timeoutMs: 5000, fetchImpl: nodeFetch });
    const created = await client.createMemory(TOKEN, {
      memory_type: 'SEMANTIC',
      content: `JME-6 HTTP 集成测试临时记忆 ${Date.now()}`,
    });
    expect(created.id).toBeTruthy();
    expect(created.status).toBe('ACTIVE');

    await expect(
      client.archiveMemory(TOKEN, created.id, 'integration test'),
    ).resolves.toBe(true);
    await expect(client.restoreMemory(TOKEN, created.id)).resolves.toBe(true);
    await client.deleteMemory(TOKEN, created.id);

    const active = await client.listMemories(TOKEN, {
      status: 'ACTIVE',
      pageSize: 100,
    });
    expect(active.data.some((item) => item.id === created.id)).toBe(false);
  });

  itIfServer('extract (local mode) produces candidates', async () => {
    const client = new JmeClient({ baseUrl: BASE, timeoutMs: 10000, fetchImpl: nodeFetch });
    const result = await client.extractMemories(TOKEN, {
      conversation:
        'user: 我喜欢用 SQLite 做本地存储\nassistant: 明白，SQLite 很适合本地优先应用。',
      conversationId: `jme6-it-${Date.now()}`,
      mode: 'local',
    });
    expect(result.engine).toBe('local');
    expect(result.candidates.length).toBeGreaterThan(0);
    const listed = await client.listCandidates(TOKEN, { pageSize: 100 });
    expect(listed.total).toBeGreaterThan(0);
  });
});
