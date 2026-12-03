import { redact } from '@/utils/redact';
import type { ProviderConfig } from '@/types/provider';

/**
 * 服务商模型列表获取（T1.6.2）。
 *
 * - 只在用户主动点击时调用，绝不自动请求；
 * - bearer key 由调用方从 SecureStore 读取后传入，本模块不打印/不返回它；
 * - 失败只返回结构化错误，不清空已保存模型；
 * - 供应商返回的模型 ID 与本地预设目录由调用方合并去重。
 */

export type ModelFetchFailurePhase =
  | 'no_key'
  | 'unsupported'
  | 'http'
  | 'network'
  | 'timeout'
  | 'parse';

export type ModelFetchResult =
  | { ok: true; modelIds: string[]; latencyMs: number }
  | {
      ok: false;
      phase: ModelFetchFailurePhase;
      message: string;
      httpStatus: number | null;
      providerCode: string | null;
    };

export interface ModelFetchOptions {
  /** 默认 30s；模型列表通常很小。 */
  timeoutMs?: number;
  fetchImpl?: (url: string, init?: RequestInit) => Promise<Response>;
}

function extractProviderCode(payload: unknown): string | null {
  if (typeof payload !== 'object' || payload === null) {
    return null;
  }
  const error = (payload as Record<string, unknown>).error;
  if (typeof error === 'object' && error !== null) {
    const record = error as Record<string, unknown>;
    for (const candidate of [record.code, record.type]) {
      if (typeof candidate === 'string' && candidate.length > 0) {
        return candidate;
      }
    }
  }
  return null;
}

/** 解析 OpenAI 风格 `{ data: [{ id }] }`，兼容字符串数组与 `{ models: [] }`。 */
export function parseModelIds(payload: unknown): string[] | null {
  if (typeof payload !== 'object' || payload === null) {
    return null;
  }
  const record = payload as Record<string, unknown>;
  const rawList = Array.isArray(record.data)
    ? record.data
    : Array.isArray(record.models)
      ? record.models
      : null;
  if (rawList === null) {
    return null;
  }

  const ids = new Set<string>();
  for (const item of rawList) {
    if (typeof item === 'string' && item.trim().length > 0) {
      ids.add(item.trim());
    } else if (typeof item === 'object' && item !== null) {
      const id = (item as Record<string, unknown>).id;
      if (typeof id === 'string' && id.trim().length > 0) {
        ids.add(id.trim());
      }
    }
  }
  return [...ids];
}

export async function fetchProviderModels(
  provider: ProviderConfig,
  bearerKey: string | null,
  options: ModelFetchOptions = {},
): Promise<ModelFetchResult> {
  if (bearerKey === null || bearerKey.trim().length === 0) {
    return {
      ok: false,
      phase: 'no_key',
      message: '未保存 API Key，无法获取模型列表。',
      httpStatus: null,
      providerCode: null,
    };
  }
  if (provider.modelsPath === null || provider.modelsPath.trim().length === 0) {
    return {
      ok: false,
      phase: 'unsupported',
      message: '该服务商未配置模型列表路径；请使用预设目录或手动添加模型。',
      httpStatus: null,
      providerCode: null,
    };
  }

  const base = provider.baseUrl.replace(/\/+$/, '');
  const path = provider.modelsPath.startsWith('/')
    ? provider.modelsPath
    : `/${provider.modelsPath}`;
  const url = `${base}${path}`;
  const timeoutMs = options.timeoutMs ?? 30_000;
  const startedAt = Date.now();

  const controller = new AbortController();
  const timer = setTimeout(
    () => controller.abort(new DOMException('Timeout', 'TimeoutError')),
    Math.max(timeoutMs, 1000),
  );

  const headers: Record<string, string> = {
    Accept: 'application/json',
  };
  Object.defineProperty(headers, 'Authorization', {
    value: `Bearer ${bearerKey}`,
    enumerable: true,
    writable: true,
    configurable: true,
  });

  try {
    const fetchImpl =
      options.fetchImpl ?? ((input, init) => globalThis.fetch(input, init));
    const response = await fetchImpl(url, {
      method: 'GET',
      headers,
      signal: controller.signal,
    });

    if (!response.ok) {
      const text = await response.text().catch(() => '');
      let message = `HTTP ${response.status}`;
      let providerCode: string | null = null;
      try {
        const parsed = JSON.parse(text) as Record<string, unknown>;
        const errorMessage = (parsed.error as Record<string, unknown> | undefined)
          ?.message;
        if (typeof errorMessage === 'string' && errorMessage.length > 0) {
          message = errorMessage;
        }
        providerCode = extractProviderCode(parsed);
      } catch {
        // 非 JSON 错误体。
      }
      return {
        ok: false,
        phase: 'http',
        message: redact(message).slice(0, 300),
        httpStatus: response.status,
        providerCode,
      };
    }

    let payload: unknown;
    try {
      payload = await response.json();
    } catch {
      return {
        ok: false,
        phase: 'parse',
        message: '模型列表响应不是有效 JSON。',
        httpStatus: response.status,
        providerCode: null,
      };
    }
    const modelIds = parseModelIds(payload);
    if (modelIds === null) {
      return {
        ok: false,
        phase: 'parse',
        message: '响应中没有可识别的模型列表（data/models）。',
        httpStatus: response.status,
        providerCode: null,
      };
    }

    return {
      ok: true,
      modelIds,
      latencyMs: Date.now() - startedAt,
    };
  } catch (error) {
    if (error instanceof Error && error.name === 'TimeoutError') {
      return {
        ok: false,
        phase: 'timeout',
        message: `获取模型列表超时（${timeoutMs}ms）。`,
        httpStatus: null,
        providerCode: null,
      };
    }
    if (error instanceof Error && error.name === 'AbortError') {
      return {
        ok: false,
        phase: 'network',
        message: '请求已取消。',
        httpStatus: null,
        providerCode: null,
      };
    }
    return {
      ok: false,
      phase: 'network',
      message:
        error instanceof Error ? redact(error.message) : '网络请求失败。',
      httpStatus: null,
      providerCode: null,
    };
  } finally {
    clearTimeout(timer);
  }
}
