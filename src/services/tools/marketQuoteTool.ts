import {
  ToolExecutionError,
  type AgentTool,
  type ToolExecutionContext,
  type ToolExecutionResult,
} from '@/types/tools';
import type { FetchLike } from './webFetchTool';

/**
 * JAI-02：免 Key 实时行情查询工具（market_quote）。
 *
 * 使用公开 Yahoo Finance Chart 接口，内置常见中英文标的映射（美股/港股/A股/加密货币/汇率/黄金）；
 * 失败时通过 ToolExecutionError 优雅降级，绝不编造任何行情数字。
 */

export const MARKET_QUOTE_TOOL_NAME = 'market_quote';

const SYMBOL_MAP: Readonly<Record<string, string>> = {
  // 美股
  苹果: 'AAPL',
  apple: 'AAPL',
  英伟达: 'NVDA',
  nvidia: 'NVDA',
  特斯拉: 'TSLA',
  tesla: 'TSLA',
  微软: 'MSFT',
  microsoft: 'MSFT',
  谷歌: 'GOOGL',
  google: 'GOOGL',
  亚马逊: 'AMZN',
  amazon: 'AMZN',
  meta: 'META',
  标普500: '^GSPC',
  纳斯达克: '^IXIC',
  // 港股
  腾讯: '0700.HK',
  tencent: '0700.HK',
  阿里: '9988.HK',
  阿里巴巴: '9988.HK',
  alibaba: '9988.HK',
  美团: '3690.HK',
  小米: '1810.HK',
  恒生指数: '^HSI',
  // A股
  茅台: '600519.SS',
  贵州茅台: '600519.SS',
  宁德时代: '300750.SZ',
  比亚迪: '002594.SZ',
  上证指数: '000001.SS',
  // 加密货币
  比特币: 'BTC-USD',
  btc: 'BTC-USD',
  bitcoin: 'BTC-USD',
  以太坊: 'ETH-USD',
  eth: 'ETH-USD',
  ethereum: 'ETH-USD',
  sol: 'SOL-USD',
  solana: 'SOL-USD',
  // 外汇与商品
  美元人民币: 'CNY=X',
  美元汇率: 'CNY=X',
  usdcny: 'CNY=X',
  欧元人民币: 'EURCNY=X',
  日元人民币: 'JPYCNY=X',
  港元人民币: 'HKDCNY=X',
  黄金: 'GC=F',
  金价: 'GC=F',
  gold: 'GC=F',
};

export function resolveMarketSymbol(rawQuery: string): string {
  const trimmed = rawQuery.trim();
  if (trimmed.length === 0) {
    return '';
  }
  const lower = trimmed.toLowerCase();
  if (SYMBOL_MAP[lower] !== undefined) {
    return SYMBOL_MAP[lower];
  }
  if (SYMBOL_MAP[trimmed] !== undefined) {
    return SYMBOL_MAP[trimmed];
  }
  for (const [key, sym] of Object.entries(SYMBOL_MAP)) {
    if (lower.includes(key)) {
      return sym;
    }
  }
  const tickerMatch = /\b([A-Za-z0-9^]{1,10}(?:\.[A-Za-z]{1,4}|-[A-Za-z]{2,5}|=X|=F)?)\b/.exec(
    trimmed,
  );
  return tickerMatch?.[1]?.toUpperCase() ?? trimmed.toUpperCase();
}

export interface MarketQuoteHistoryPoint {
  date: string;
  close: number;
}

export interface MarketQuotePayload {
  symbol: string;
  query: string;
  currency: string;
  price: number;
  previousClose: number | null;
  change: number | null;
  changePercent: number | null;
  dayHigh: number | null;
  dayLow: number | null;
  timestamp: string | null;
  range: '5d' | '1mo';
  history: MarketQuoteHistoryPoint[];
}

function roundNum(val: number, digits = 4): number {
  const factor = 10 ** digits;
  return Math.round(val * factor) / factor;
}

function formatUtcDay(sec: number): string {
  const d = new Date(sec * 1000);
  const y = d.getUTCFullYear();
  const m = String(d.getUTCMonth() + 1).padStart(2, '0');
  const day = String(d.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function createMarketQuoteTool(
  fetchImpl: FetchLike = (url, init) => globalThis.fetch(url, init),
): AgentTool<{ query: string; range?: string }> {
  return {
    name: MARKET_QUOTE_TOOL_NAME,
    description:
      '免 Key 查询美股/港股/A股/加密货币/汇率/黄金的最新价格、涨跌幅与 5 日/1 月历史收盘曲线。',
    parameters: {
      type: 'object',
      properties: {
        query: {
          type: 'string',
          description: '标的名称或代码，如 苹果、AAPL、腾讯、比特币、美元人民币。',
        },
        range: {
          type: 'string',
          description: '历史区间：5d 或 1mo（默认 5d）。',
        },
      },
      required: ['query'],
      additionalProperties: false,
    },
    timeoutMs: 8_000,
    async execute(args, context: ToolExecutionContext): Promise<ToolExecutionResult> {
      const rawQuery = typeof args.query === 'string' ? args.query.trim() : '';
      if (rawQuery.length === 0) {
        throw new ToolExecutionError('请提供要查询的行情标的名称或代码。', 'invalid_arguments');
      }
      const range: '5d' | '1mo' = args.range === '1mo' ? '1mo' : '5d';
      const symbol = resolveMarketSymbol(rawQuery);
      const url = `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(
        symbol,
      )}?range=${range}&interval=1d`;

      let response: Response;
      try {
        response = await fetchImpl(url, {
          method: 'GET',
          headers: { Accept: 'application/json' },
          signal: context.signal,
        });
      } catch (error) {
        if (context.signal.aborted) {
          throw new ToolExecutionError('行情查询已取消。', 'aborted');
        }
        throw new ToolExecutionError(
          `行情接口请求失败：${error instanceof Error ? error.message : '网络异常'}`,
          'upstream_error',
        );
      }

      if (!response.ok) {
        throw new ToolExecutionError(
          `行情接口返回 HTTP ${response.status}（标的：${symbol}）。`,
          'upstream_error',
        );
      }

      let data: {
        chart?: {
          result?: Array<{
            meta?: {
              symbol?: string;
              currency?: string;
              regularMarketPrice?: number;
              chartPreviousClose?: number;
              previousClose?: number;
              regularMarketDayHigh?: number;
              regularMarketDayLow?: number;
              regularMarketTime?: number;
            };
            timestamp?: number[];
            indicators?: {
              quote?: Array<{
                close?: Array<number | null>;
              }>;
            };
          }>;
          error?: { description?: string } | null;
        };
      };
      try {
        data = (await response.json()) as typeof data;
      } catch {
        throw new ToolExecutionError('行情接口返回了无法解析的数据。', 'upstream_error');
      }

      const result = data.chart?.result?.[0];
      const meta = result?.meta;
      const price = meta?.regularMarketPrice;
      if (meta === undefined || typeof price !== 'number' || !Number.isFinite(price)) {
        const desc = data.chart?.error?.description;
        throw new ToolExecutionError(
          desc ? `未查到「${symbol}」行情：${desc}` : `未查到「${symbol}」有效行情数据。`,
          'upstream_error',
        );
      }

      const prev =
        typeof meta.chartPreviousClose === 'number' && Number.isFinite(meta.chartPreviousClose)
          ? meta.chartPreviousClose
          : typeof meta.previousClose === 'number' && Number.isFinite(meta.previousClose)
            ? meta.previousClose
            : null;
      const change = prev !== null ? roundNum(price - prev, 4) : null;
      const changePercent =
        prev !== null && prev !== 0 ? roundNum(((price - prev) / prev) * 100, 2) : null;

      const timestamps = result?.timestamp ?? [];
      const closes = result?.indicators?.quote?.[0]?.close ?? [];
      const history: MarketQuoteHistoryPoint[] = [];
      for (let i = 0; i < timestamps.length; i += 1) {
        const ts = timestamps[i];
        const cl = closes[i];
        if (typeof ts === 'number' && typeof cl === 'number' && Number.isFinite(cl)) {
          history.push({ date: formatUtcDay(ts), close: roundNum(cl, 4) });
        }
      }

      const payload: MarketQuotePayload = {
        symbol: meta.symbol ?? symbol,
        query: rawQuery,
        currency: meta.currency ?? 'USD',
        price: roundNum(price, 4),
        previousClose: prev !== null ? roundNum(prev, 4) : null,
        change,
        changePercent,
        dayHigh:
          typeof meta.regularMarketDayHigh === 'number' && Number.isFinite(meta.regularMarketDayHigh)
            ? roundNum(meta.regularMarketDayHigh, 4)
            : null,
        dayLow:
          typeof meta.regularMarketDayLow === 'number' && Number.isFinite(meta.regularMarketDayLow)
            ? roundNum(meta.regularMarketDayLow, 4)
            : null,
        timestamp:
          typeof meta.regularMarketTime === 'number'
            ? new Date(meta.regularMarketTime * 1000).toISOString()
            : null,
        range,
        history,
      };

      const pctText =
        changePercent !== null
          ? ` (${changePercent >= 0 ? '+' : ''}${changePercent.toFixed(2)}%)`
          : '';
      return {
        content: JSON.stringify(payload, null, 2),
        summary: `${payload.symbol} ${payload.price} ${payload.currency}${pctText}`,
      };
    },
  };
}
