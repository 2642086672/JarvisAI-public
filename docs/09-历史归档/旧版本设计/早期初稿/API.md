# JarvisAI — 模型接入与路由

## 1. 统一接口

```ts
// src/types/ai.ts
export type Role = 'system' | 'user' | 'assistant';

export interface ChatMessage {
  role: Role;
  content: string;
}

export interface ChatRequest {
  modelApiId: string;        // 送进 API 的真实 model 字符串
  messages: ChatMessage[];
  maxOutputTokens?: number;
  temperature?: number;
  signal?: AbortSignal;
  timeoutMs?: number;
  extra?: Record<string, unknown>;
}

export interface Usage {
  inputTokens: number;
  outputTokens: number;
  cachedTokens: number;
  /** 服务商未返回 usage 时为 true，费用按估算值记 */
  estimated: boolean;
}

export interface ChatResponse {
  content: string;
  usage: Usage;
  raw?: unknown;
  finishReason?: 'stop' | 'length' | 'aborted' | 'error';
}

export type AIErrorCode =
  | 'AUTH' | 'RATE_LIMIT' | 'QUOTA' | 'TIMEOUT'
  | 'NETWORK' | 'BAD_REQUEST' | 'MODEL_NOT_FOUND' | 'SERVER' | 'UNKNOWN';

export interface AIError {
  code: AIErrorCode;
  message: string;
  httpStatus?: number;
  retryable: boolean;
}

export interface ConnectionResult {
  ok: boolean;
  latencyMs: number;
  error?: AIError;
  /** 探测到的模型列表，端点支持 /models 时返回 */
  models?: string[];
}

export interface AIProvider {
  readonly id: string;
  readonly name: string;
  chat(req: ChatRequest): Promise<ChatResponse>;
  streamChat(
    req: ChatRequest,
    onChunk: (delta: string) => void
  ): Promise<ChatResponse>;
  testConnection(): Promise<ConnectionResult>;
}
```

所有 Provider 构造时注入 `baseUrl`、`apiKey`、能力开关，自身不读配置、不碰数据库。

## 2. OpenAI-compatible Provider

DeepSeek 走同一实现，只换 baseUrl 与能力开关。

```ts
// src/services/ai/openaiCompatible.ts
import type { AIProvider, ChatRequest, ChatResponse, ConnectionResult, Usage } from '../../types/ai';
import { toAIError } from './errors';

export interface OpenAIProviderOptions {
  id: string;
  name: string;
  baseUrl: string;
  apiKey: string;
  supportsStream: boolean;
  supportsUsage: boolean;
  supportsMaxTokens: boolean;
  extraHeaders?: Record<string, string>;
}

export class OpenAICompatibleProvider implements AIProvider {
  constructor(private readonly o: OpenAIProviderOptions) {}

  get id() { return this.o.id; }
  get name() { return this.o.name; }

  private headers(): Record<string, string> {
    return {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${this.o.apiKey}`,
      ...(this.o.extraHeaders ?? {}),
    };
  }

  private body(req: ChatRequest, stream: boolean): Record<string, unknown> {
    const b: Record<string, unknown> = {
      model: req.modelApiId,
      messages: req.messages,
      stream,
    };
    if (this.o.supportsMaxTokens && req.maxOutputTokens) b.max_tokens = req.maxOutputTokens;
    if (req.temperature !== undefined) b.temperature = req.temperature;
    return b;
  }

  async chat(req: ChatRequest): Promise<ChatResponse> {
    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(), req.timeoutMs ?? 60000);
    // 外部终止与超时都要生效，任一触发即断开
    req.signal?.addEventListener('abort', () => ctl.abort(), { once: true });
    try {
      const res = await fetch(`${this.o.baseUrl}/chat/completions`, {
        method: 'POST',
        headers: this.headers(),
        body: JSON.stringify(this.body(req, false)),
        signal: ctl.signal,
      });
      if (!res.ok) throw await toAIError(res);
      const json = await res.json();
      return {
        content: json.choices?.[0]?.message?.content ?? '',
        usage: this.extractUsage(json.usage),
        raw: json,
        finishReason: json.choices?.[0]?.finish_reason === 'length' ? 'length' : 'stop',
      };
    } finally {
      clearTimeout(timer);
    }
  }

  async streamChat(
    req: ChatRequest,
    onChunk: (delta: string) => void
  ): Promise<ChatResponse> {
    if (!this.o.supportsStream) return this.chat(req);

    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(), req.timeoutMs ?? 60000);
    req.signal?.addEventListener('abort', () => ctl.abort(), { once: true });

    let content = '';
    let usage: Usage = { inputTokens: 0, outputTokens: 0, cachedTokens: 0, estimated: true };
    let finishReason: ChatResponse['finishReason'] = 'stop';

    try {
      const res = await fetch(`${this.o.baseUrl}/chat/completions`, {
        method: 'POST',
        headers: this.headers(),
        body: JSON.stringify(this.body(req, true)),
        signal: ctl.signal,
      });
      if (!res.ok) throw await toAIError(res);

      const reader = res.body?.getReader();
      if (!reader) throw { code: 'UNKNOWN', message: 'response body is null', retryable: false };
      const decoder = new TextDecoder();
      let buf = '';

      // SSE 按行切；\r\n 与 \n 混用都要处理，跨 chunk 的半行留在 buf 里
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buf += decoder.decode(value, { stream: true });
        const lines = buf.split(/\r?\n/);
        buf = lines.pop() ?? '';
        for (const line of lines) {
          const t = line.trim();
          if (!t.startsWith('data:')) continue;
          const payload = t.slice(5).trim();
          if (payload === '[DONE]') { finishReason = 'stop'; continue; }
          try {
            const j = JSON.parse(payload);
            const delta = j.choices?.[0]?.delta?.content;
            if (typeof delta === 'string' && delta.length > 0) {
              content += delta;
              onChunk(delta);
            }
            // 部分服务商把 usage 挂在最后一个 chunk 上
            if (j.usage) usage = this.extractUsage(j.usage);
            const fr = j.choices?.[0]?.finish_reason;
            if (fr === 'length') finishReason = 'length';
          } catch { /* 心跳或非 JSON 行，跳过不中断流 */ }
        }
      }

      // 未返回 usage 时按字符数估算，标记为估算值，结算时如实记账
      if (usage.inputTokens === 0 && usage.outputTokens === 0) {
        usage = {
          inputTokens: estimateTokens(req.messages.map(m => m.content).join('\n')),
          outputTokens: estimateTokens(content),
          cachedTokens: 0,
          estimated: !this.o.supportsUsage,
        };
      }
      return { content, usage, finishReason };
    } catch (e: unknown) {
      const err = ctl.signal.aborted ? { code: 'TIMEOUT' as const, message: 'aborted or timeout', retryable: false } : (e as never);
      if (ctl.signal.aborted) finishReason = 'aborted';
      throw err;
    } finally {
      clearTimeout(timer);
    }
  }

  async testConnection(): Promise<ConnectionResult> {
    const t0 = Date.now();
    try {
      const res = await fetch(`${this.o.baseUrl}/models`, { headers: this.headers() });
      const latencyMs = Date.now() - t0;
      if (!res.ok) return { ok: false, latencyMs, error: await toAIError(res) };
      const j = await res.json().catch(() => null);
      return { ok: true, latencyMs, models: j?.data?.map((m: { id: string }) => m.id) };
    } catch (e) {
      return { ok: false, latencyMs: Date.now() - t0, error: { code: 'NETWORK', message: String(e), retryable: true } };
    }
  }

  private extractUsage(u: any): Usage {
    if (!u) return { inputTokens: 0, outputTokens: 0, cachedTokens: 0, estimated: true };
    return {
      inputTokens: u.prompt_tokens ?? 0,
      outputTokens: u.completion_tokens ?? 0,
      cachedTokens: u.prompt_cache_hit_tokens ?? u.prompt_tokens_details?.cached_tokens ?? 0,
      estimated: false,
    };
  }
}

// 无 usage 时的粗估：中日韩字符 ≈ 1 token/字，拉丁 ≈ 4 字符/token
export function estimateTokens(text: string): number {
  let cjk = 0, other = 0;
  for (const ch of text) {
    if (/[\u4e00-\u9fff\u3040-\u30ff\uac00-\ud7af]/.test(ch)) cjk++;
    else other++;
  }
  return Math.ceil(cjk + other / 4);
}
```

## 3. 错误规范化

```ts
// src/services/ai/errors.ts
import type { AIError } from '../../types/ai';

const RETRYABLE = new Set([408, 409, 429, 500, 502, 503, 504]);

export async function toAIError(res: Response): Promise<AIError> {
  const text = await res.text().catch(() => '');
  let code: AIError['code'] = 'UNKNOWN';
  if (res.status === 401 || res.status === 403) code = 'AUTH';
  else if (res.status === 402) code = 'QUOTA';
  else if (res.status === 429) code = 'RATE_LIMIT';
  else if (res.status === 408 || res.status === 504) code = 'TIMEOUT';
  else if (res.status === 404) code = 'MODEL_NOT_FOUND';
  else if (res.status >= 400 && res.status < 500) code = 'BAD_REQUEST';
  else if (res.status >= 500) code = 'SERVER';
  return {
    code,
    message: text.slice(0, 500) || `HTTP ${res.status}`,
    httpStatus: res.status,
    retryable: RETRYABLE.has(res.status),
  };
}
```

重试策略：`retryable` 为真时最多重试 1 次，间隔 800ms；401/403/402/400 一律不重试。停止生成触发的 abort 不计入重试。

## 4. 路由

### 4.1 模式

- `manual`：用户选了模型就用，不可用则报错，不替换。
- `auto`：按任务类型 + 角色标签选，可用性/预算不满足时向低价降级。

### 4.2 任务分类（V1.0 用规则，不调模型分类）

```ts
// src/services/ai/router.ts
export type TaskKind = 'chat' | 'qa' | 'long_text' | 'reasoning' | 'code_review' | 'evaluation';

export function classifyTask(input: string): TaskKind {
  const len = input.length;
  if (/```|function |class |接口|报错|堆栈|traceback/.test(input)) return 'code_review';
  if (/评估|权衡|方案|利弊|选型|架构/.test(input)) return 'evaluation';
  if (/证明|推导|为什么|本质|推理|逻辑/.test(input)) return 'reasoning';
  if (len > 3000) return 'long_text';
  if (len > 200) return 'qa';
  return 'chat';
}

const ROLE_BY_TASK: Record<TaskKind, string[]> = {
  chat: ['fast', 'pro'],
  qa: ['fast', 'pro'],
  long_text: ['pro', 'reasoning'],
  reasoning: ['reasoning', 'pro'],
  code_review: ['review', 'pro'],
  evaluation: ['reasoning', 'pro'],
};
```

`role_tag` 由用户在模型配置页填写。匹配顺序即降级顺序：第一个不可用就试第二个，都不可用则报错。价格约束额外校验：候选模型必须 `当前账本余额 >= 预估成本`。

### 4.3 决策流程

```
用户发送
  → 读 route.mode
  → manual: 用指定模型；不可用/超预算 → 拒绝并提示
  → auto:
      1. classifyTask
      2. 取 ROLE_BY_TASK 候选列表（按 role_tag 查 enabled=1 的模型，按价格升序）
      3. 逐个检查：enabled、密钥存在、连通性缓存未过期
      4. 逐个预估成本，检查预算（含在途预留）
      5. 命中即预留下单
      6. 全不命中 → 返回 ROUTE_FAILED，附原因（无可用模型 / 预算不足 / 缺价格）
  → 发起请求
  → 结算实际 usage，释放预留
  → 更新统计
```

预估成本 = `estimateTokens(prompt) * inputPrice + maxOutputTokens * outputPrice`，即按最坏情况预留。

### 4.4 禁忌

- 不因失败把 `fast` 换成 `reasoning`。
- 不并发抢同一预算（见 BUDGET.md 的原子预留）。
- 不静默降级到无价格配置的模型。

## 5. 连通性缓存

`testConnection()` 结果缓存 10 分钟，存 `app_settings`，键 `provider.<id>.health`，值 `{ok, latencyMs, at}`。失败状态不阻止重试，只用于路由排序。

## 6. 模型 ID 来源

`models.model_id` 必须由用户在模型管理页填写或由 `/models` 探测后选择。代码中不出现任何硬编码的供应商 model 字符串。默认 seed 数据见 `src/constants/seedModels.ts`，其中 `model_id` 留空并要求用户补全，补全前该模型 `enabled=0`。
