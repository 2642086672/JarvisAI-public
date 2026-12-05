import { describe, expect, it, jest } from '@jest/globals';
import {
  PcBridgeClient,
  PcBridgeError,
  clampCcSwitchLogsLimit,
  clampCcSwitchSummaryDays,
  mapCcSwitchLogs,
  mapCcSwitchSummary,
  sanitizeCcSwitchAppTypeFilter,
  type PcBridgeFetch,
} from '@/services/bridge/bridgeClient';

/**
 * COST-CCSWITCH-01：bridgeClient 的电脑端用量接口。
 * 断言 URL / 查询参数 / Bearer 头、snake→camel 映射、available:false 降级、
 * 非法 JSON → invalid_response、401 → unauthorized。
 */

const TOKEN = 'tok-CCSWITCH-SECRET-987654';
const BASE = 'http://192.168.1.10:8788';

function jsonResponse(status: number, body: unknown): Response {
  return {
    ok: status >= 200 && status < 300,
    status,
    json: async () => body,
  } as unknown as Response;
}

function clientWith(fetchImpl: PcBridgeFetch): PcBridgeClient {
  return new PcBridgeClient({ baseUrl: BASE, token: TOKEN, fetchImpl });
}

async function expectBridgeError(
  promise: Promise<unknown>,
  code: string,
): Promise<PcBridgeError> {
  const error = await promise.then(
    () => null,
    (caught: unknown) => caught,
  );
  expect(error).toBeInstanceOf(PcBridgeError);
  expect((error as PcBridgeError).code).toBe(code);
  return error as PcBridgeError;
}

const SUMMARY_BODY = {
  available: true,
  reason: null,
  days: 30,
  currency: 'USD',
  as_of: '2026-12-03T00:00:00Z',
  totals: {
    today_usd: 1.2345,
    month_usd: 12.3456,
    range_usd: 23.4567,
    request_count: 420,
    input_tokens: 100_000,
    output_tokens: 50_000,
    cache_read_tokens: 500_000,
    cache_creation_tokens: 20_000,
  },
  by_app: [
    {
      app_type: 'opencode',
      request_count: 100,
      total_cost_usd: 6.55,
      input_tokens: 216,
      output_tokens: 70_705,
      cache_read_tokens: 31_093_402,
      cache_creation_tokens: 1_094_698,
    },
  ],
  by_model: [
    {
      model: 'claude-sonnet-5-5',
      provider_name: 'Codingpass',
      request_count: 107,
      total_cost_usd: 6.55,
    },
  ],
  daily_trend: [
    { date: '2026-12-02', request_count: 40, total_cost_usd: 1.23 },
  ],
};

const LOGS_BODY = {
  available: true,
  reason: null,
  items: [
    {
      request_id: 'req_123',
      created_at: 1_764_700_000,
      app_type: 'opencode',
      provider_name: 'Codingpass',
      model: 'claude-sonnet-5-5',
      status_code: 200,
      input_tokens: 216,
      output_tokens: 70_705,
      cache_read_tokens: 31_093_402,
      cache_creation_tokens: 1_094_698,
      total_cost_usd: 6.55,
      data_source: 'session',
    },
  ],
};

describe('CC Switch summary endpoint', () => {
  it('calls the contract path with the default 30 days and Bearer auth', async () => {
    const fetchImpl = jest.fn<PcBridgeFetch>(async () =>
      jsonResponse(200, SUMMARY_BODY),
    );
    const summary = await clientWith(fetchImpl).getCcSwitchSummary();

    expect(fetchImpl).toHaveBeenCalledTimes(1);
    const [url, init] = fetchImpl.mock.calls[0] as [string, RequestInit];
    expect(url).toBe(
      'http://192.168.1.10:8788/api/v1/cost/summary?days=30',
    );
    expect(init.method).toBe('GET');
    expect((init.headers as Record<string, string>).Authorization).toBe(
      `Bearer ${TOKEN}`,
    );
    expect(summary.available).toBe(true);
  });

  it('clamps days to 1..90 before sending', async () => {
    const fetchImpl = jest.fn<PcBridgeFetch>(async () =>
      jsonResponse(200, SUMMARY_BODY),
    );
    const client = clientWith(fetchImpl);

    await client.getCcSwitchSummary(365);
    await client.getCcSwitchSummary(0);
    await client.getCcSwitchSummary(-7);

    const urls = fetchImpl.mock.calls.map((call) => (call as [string])[0]);
    expect(urls).toEqual([
      'http://192.168.1.10:8788/api/v1/cost/summary?days=90',
      'http://192.168.1.10:8788/api/v1/cost/summary?days=1',
      'http://192.168.1.10:8788/api/v1/cost/summary?days=1',
    ]);
    expect(clampCcSwitchSummaryDays(undefined)).toBe(30);
    expect(clampCcSwitchSummaryDays(Number.NaN)).toBe(30);
    expect(clampCcSwitchSummaryDays(30.9)).toBe(30);
  });

  it('maps snake_case wire fields to the camelCase domain model', async () => {
    const summary = await clientWith(async () =>
      jsonResponse(200, SUMMARY_BODY),
    ).getCcSwitchSummary();

    expect(summary.days).toBe(30);
    expect(summary.currency).toBe('USD');
    expect(summary.asOf).toBe('2026-12-03T00:00:00Z');
    expect(summary.reason).toBeNull();
    expect(summary.totals).toEqual({
      todayUsd: 1.2345,
      monthUsd: 12.3456,
      rangeUsd: 23.4567,
      requestCount: 420,
      inputTokens: 100_000,
      outputTokens: 50_000,
      cacheReadTokens: 500_000,
      cacheCreationTokens: 20_000,
      totalTokens: 670_000,
    });
    expect(summary.byApp).toEqual([
      {
        appType: 'opencode',
        requestCount: 100,
        totalCostUsd: 6.55,
        inputTokens: 216,
        outputTokens: 70_705,
        cacheReadTokens: 31_093_402,
        cacheCreationTokens: 1_094_698,
      },
    ]);
    expect(summary.byModel).toEqual([
      {
        model: 'claude-sonnet-5-5',
        providerName: 'Codingpass',
        requestCount: 107,
        totalCostUsd: 6.55,
      },
    ]);
    expect(summary.dailyTrend).toEqual([
      {
        date: '2026-12-02',
        requestCount: 40,
        totalCostUsd: 1.23,
        inputTokens: 0,
        outputTokens: 0,
        cacheReadTokens: 0,
        cacheCreationTokens: 0,
        totalTokens: 0,
      },
    ]);
  });

  it('degrades gracefully when the backend reports available:false', async () => {
    const summary = await clientWith(async () =>
      jsonResponse(200, {
        available: false,
        reason: 'db_not_found',
        days: 30,
        currency: 'USD',
        totals: { today_usd: '', month_usd: 'oops', range_usd: null },
        by_app: [],
        by_model: [],
        daily_trend: [],
      }),
    ).getCcSwitchSummary();

    expect(summary.available).toBe(false);
    expect(summary.reason).toBe('db_not_found');
    expect(summary.totals.todayUsd).toBe(0);
    expect(summary.totals.monthUsd).toBe(0);
    expect(summary.totals.rangeUsd).toBe(0);
    expect(summary.byApp).toEqual([]);
  });

  it('tolerates missing fields without throwing (zeros / null / empty arrays)', async () => {
    const summary = await clientWith(async () =>
      jsonResponse(200, { available: false }),
    ).getCcSwitchSummary();

    expect(summary).toEqual({
      available: false,
      reason: null,
      days: 30,
      startDate: null,
      endDate: null,
      currency: 'USD',
      asOf: null,
      totals: {
        todayUsd: 0,
        monthUsd: 0,
        rangeUsd: 0,
        requestCount: 0,
        inputTokens: 0,
        outputTokens: 0,
        cacheReadTokens: 0,
        cacheCreationTokens: 0,
        totalTokens: 0,
      },
      byApp: [],
      byModel: [],
      dailyTrend: [],
    });
  });

  it('rejects available:true without a totals object as invalid_response', async () => {
    await expectBridgeError(
      clientWith(async () =>
        jsonResponse(200, { available: true, by_app: [] }),
      ).getCcSwitchSummary(),
      'invalid_response',
    );
  });

  it('maps 401 to unauthorized without leaking the token', async () => {
    const error = await expectBridgeError(
      clientWith(async () => jsonResponse(401, { detail: 'bad token' })).getCcSwitchSummary(),
      'unauthorized',
    );
    expect(error.status).toBe(401);
    expect(error.message).not.toContain(TOKEN);
  });

  it('maps non-JSON bodies to invalid_response', async () => {
    const brokenFetch: PcBridgeFetch = async () =>
      ({
        ok: true,
        status: 200,
        json: async () => {
          throw new SyntaxError('Unexpected token < in JSON');
        },
      }) as unknown as Response;
    await expectBridgeError(
      clientWith(brokenFetch).getCcSwitchSummary(),
      'invalid_response',
    );
  });

  it('maps a rejected fetch to unreachable instead of throwing raw errors', async () => {
    const error = await expectBridgeError(
      clientWith(async () => {
        throw new TypeError(`Network request failed ${TOKEN}`);
      }).getCcSwitchSummary(),
      'unreachable',
    );
    expect(error.message).not.toContain(TOKEN);
  });
});

describe('CC Switch logs endpoint', () => {
  it('calls the contract path with limit and optional app_type filter', async () => {
    const fetchImpl = jest.fn<PcBridgeFetch>(async () =>
      jsonResponse(200, LOGS_BODY),
    );
    const client = clientWith(fetchImpl);

    await client.getCcSwitchLogs();
    await client.getCcSwitchLogs(500, 'opencode');
    await client.getCcSwitchLogs(0, 'bad app type!');

    const urls = fetchImpl.mock.calls.map((call) => (call as [string])[0]);
    expect(urls).toEqual([
      'http://192.168.1.10:8788/api/v1/cost/logs?limit=50',
      'http://192.168.1.10:8788/api/v1/cost/logs?limit=100&app_type=opencode',
      'http://192.168.1.10:8788/api/v1/cost/logs?limit=1',
    ]);
    expect(clampCcSwitchLogsLimit(undefined)).toBe(50);
    expect(clampCcSwitchLogsLimit(1000)).toBe(100);
    expect(sanitizeCcSwitchAppTypeFilter('claude_code')).toBe('claude_code');
    expect(sanitizeCcSwitchAppTypeFilter('a b')).toBeNull();
    expect(sanitizeCcSwitchAppTypeFilter(null)).toBeNull();
  });

  it('maps log items to camelCase and keeps created_at in seconds', async () => {
    const logs = await clientWith(async () =>
      jsonResponse(200, LOGS_BODY),
    ).getCcSwitchLogs(50, 'opencode');

    expect(logs.available).toBe(true);
    expect(logs.reason).toBeNull();
    expect(logs.items).toEqual([
      {
        requestId: 'req_123',
        createdAt: 1_764_700_000,
        appType: 'opencode',
        providerName: 'Codingpass',
        model: 'claude-sonnet-5-5',
        statusCode: 200,
        inputTokens: 216,
        outputTokens: 70_705,
        cacheReadTokens: 31_093_402,
        cacheCreationTokens: 1_094_698,
        totalCostUsd: 6.55,
        dataSource: 'session',
      },
    ]);
  });

  it('drops single dirty rows instead of failing the whole response', async () => {
    const logs = await clientWith(async () =>
      jsonResponse(200, {
        available: true,
        reason: null,
        items: [
          'not-an-object',
          null,
          {
            request_id: 'req_ok',
            created_at: 'not-a-number',
            status_code: null,
            total_cost_usd: 'NaN',
          },
        ],
      }),
    ).getCcSwitchLogs();

    expect(logs.items).toHaveLength(1);
    expect(logs.items[0]?.requestId).toBe('req_ok');
    expect(logs.items[0]?.createdAt).toBe(0);
    expect(logs.items[0]?.statusCode).toBeNull();
    expect(logs.items[0]?.totalCostUsd).toBe(0);
    expect(logs.items[0]?.cacheReadTokens).toBe(0);
  });

  it('returns an empty list with the reason when the database is unavailable', async () => {
    const logs = await clientWith(async () =>
      jsonResponse(200, { available: false, reason: 'db_unavailable' }),
    ).getCcSwitchLogs();

    expect(logs).toEqual({
      available: false,
      reason: 'db_unavailable',
      items: [],
    });
  });

  it('rejects available:true without an items array as invalid_response', async () => {
    await expectBridgeError(
      clientWith(async () =>
        jsonResponse(200, { available: true, items: 'nope' }),
      ).getCcSwitchLogs(),
      'invalid_response',
    );
  });

  it('maps 500 to server_error', async () => {
    await expectBridgeError(
      clientWith(async () => jsonResponse(500, {})).getCcSwitchLogs(),
      'server_error',
    );
  });
});

describe('CC Switch mapping helpers', () => {
  it('never throws a non PcBridgeError for structurally broken bodies', () => {
    for (const body of [null, undefined, 42, 'text', []]) {
      expect(() => mapCcSwitchSummary(body)).toThrow(PcBridgeError);
      expect(() => mapCcSwitchLogs(body)).toThrow(PcBridgeError);
    }
    expect(() =>
      mapCcSwitchSummary({ available: 'yes', totals: {} }),
    ).toThrow(PcBridgeError);
  });

  it('maps unknown reason strings to null and clamps the echoed days', () => {
    const summary = mapCcSwitchSummary({
      available: false,
      reason: 'weird',
      days: 500,
      totals: {},
    });
    expect(summary.reason).toBe('db_unavailable');
    expect(summary.days).toBe(90);
  });
});
