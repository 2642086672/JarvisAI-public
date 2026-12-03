import type {
  NewModelInput,
  NewProviderInput,
} from '@/types/provider';

/**
 * Provider / 模型配置校验（纯函数，供 UI 表单与连接测试共用）。
 * 校验失败返回可读的中文问题列表，不做任何网络 IO。
 */

export interface ValidationIssue {
  field: string;
  message: string;
}

const URL_PATTERN = /^https?:\/\//i;

export function isValidHttpUrl(value: string): { ok: true; url: string } | { ok: false; reason: string } {
  const trimmed = value.trim();
  if (trimmed.length === 0) {
    return { ok: false, reason: 'Base URL 不能为空。' };
  }
  if (!URL_PATTERN.test(trimmed)) {
    return { ok: false, reason: 'Base URL 必须以 http:// 或 https:// 开头。' };
  }
  try {
    const parsed = new URL(trimmed);
    if (parsed.username.length > 0 || parsed.password.length > 0) {
      return { ok: false, reason: 'Base URL 不允许携带用户名或密码。' };
    }
    return { ok: true, url: parsed.toString() };
  } catch {
    return { ok: false, reason: 'Base URL 不是有效的 URL。' };
  }
}

export function validateProviderConfig(
  input: Pick<
    NewProviderInput,
    'name' | 'baseUrl' | 'chatCompletionsPath' | 'allowInsecureHttp'
  >,
): ValidationIssue[] {
  const issues: ValidationIssue[] = [];

  if (input.name.trim().length === 0) {
    issues.push({ field: 'name', message: 'Provider 名称不能为空。' });
  }

  const url = isValidHttpUrl(input.baseUrl);
  if (!url.ok) {
    issues.push({ field: 'baseUrl', message: url.reason });
  } else if (url.url.startsWith('http://') && !input.allowInsecureHttp) {
    issues.push({
      field: 'baseUrl',
      message: '正式配置只允许 HTTPS；本机开发联调需显式启用“允许 HTTP”开关。',
    });
  }

  const path = input.chatCompletionsPath.trim();
  if (path.length === 0 || !path.startsWith('/')) {
    issues.push({
      field: 'chatCompletionsPath',
      message: 'Chat Completions 路径必须以 / 开头。',
    });
  }

  return issues;
}

export function validateModelConfig(
  input: Pick<
    NewModelInput,
    'apiModelId' | 'displayName' | 'contextWindowTokens' | 'maxOutputTokens'
  >,
): ValidationIssue[] {
  const issues: ValidationIssue[] = [];

  if (input.apiModelId.trim().length === 0) {
    issues.push({ field: 'apiModelId', message: 'API Model ID 不能为空。' });
  }
  if (input.displayName.trim().length === 0) {
    issues.push({ field: 'displayName', message: '展示名称不能为空。' });
  }
  if (
    !Number.isFinite(input.contextWindowTokens) ||
    input.contextWindowTokens <= 0
  ) {
    issues.push({
      field: 'contextWindowTokens',
      message: '上下文窗口 Token 数必须为正整数。',
    });
  }
  if (
    !Number.isFinite(input.maxOutputTokens) ||
    input.maxOutputTokens < 1 ||
    input.maxOutputTokens > 393216
  ) {
    issues.push({
      field: 'maxOutputTokens',
      message: '最大输出 Token 数必须在 1 到 393216 之间。',
    });
  }

  return issues;
}

/** 连接测试前置检查：配置完整性 → 密钥存在 → HTTPS → 模型 → 价格。 */
export type ConnectionPreflight =
  | { ok: true }
  | { ok: false; field: string; message: string };

export function preflightConnection(input: {
  hasName: boolean;
  hasBaseUrl: boolean;
  hasChatPath: boolean;
  hasModelId: boolean;
  hasKeySaved: boolean;
  baseUrlIsHttps: boolean;
  allowInsecureHttp: boolean;
  hasPrice: boolean;
}): ConnectionPreflight {
  if (!input.hasName) {
    return { ok: false, field: 'name', message: 'Provider 名称未保存。' };
  }
  if (!input.hasBaseUrl) {
    return { ok: false, field: 'baseUrl', message: 'Base URL 未配置。' };
  }
  if (!input.hasChatPath) {
    return {
      ok: false,
      field: 'chatCompletionsPath',
      message: 'Chat Completions 路径未配置。',
    };
  }
  if (!input.hasKeySaved) {
    return {
      ok: false,
      field: 'apiKey',
      message: 'API Key 未保存，请先在 Provider 编辑页填写并保存。',
    };
  }
  if (!input.baseUrlIsHttps && !input.allowInsecureHttp) {
    return {
      ok: false,
      field: 'baseUrl',
      message: 'Base URL 不是 HTTPS；本地开发环境需显式开启“允许 HTTP”。',
    };
  }
  if (!input.hasModelId) {
    return {
      ok: false,
      field: 'apiModelId',
      message: '测试模型未配置，请至少添加一个模型。',
    };
  }
  if (!input.hasPrice) {
    return {
      ok: false,
      field: 'price',
      message: '模型价格未配置；价格未知时不允许发起真实请求。',
    };
  }
  return { ok: true };
}
