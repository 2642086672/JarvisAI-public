/**
 * 流式请求使用的 Fetch 实现。
 *
 * React Native 的全局 fetch（whatwg-fetch polyfill）不保证
 * Response.body 可增量读取；Expo SDK 52+ 提供 `expo/fetch`
 * （WinterCG 实现），其 Response.body 是真正的 ReadableStream。
 *
 * 运行时优先 expo/fetch；不可用时退回全局 fetch（此时 SSE 只能
 * 整体读取后解析，实时性下降但不影响正确性）。
 */

export type FetchLike = (url: string, init?: RequestInit) => Promise<Response>;

let cached: FetchLike | null = null;

export async function getStreamFetch(): Promise<FetchLike> {
  if (cached !== null) {
    return cached;
  }
  try {
    const mod = (await import('expo/fetch')) as { fetch?: FetchLike };
    if (typeof mod.fetch === 'function') {
      cached = mod.fetch;
      return cached;
    }
  } catch {
    // 非 Expo 环境或旧 SDK：退回全局实现。
  }
  cached = (url, init) => globalThis.fetch(url, init);
  return cached;
}

/** 仅测试使用。 */
export function setStreamFetchForTest(next: FetchLike | null): void {
  cached = next;
}
