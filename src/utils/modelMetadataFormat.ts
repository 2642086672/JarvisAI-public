import type { MetadataStatus, PriceEntry, ReasoningOption } from '@/types/provider';
import type { ModelConfig } from '@/types/provider';

/** T1.8：元数据展示文案（纯函数，供列表/表单复用）。 */

export function formatContextWindow(tokens: number): string {
  if (!Number.isFinite(tokens) || tokens <= 0) return '未知';
  if (tokens >= 1024 * 1024) {
    const millions = tokens / (1024 * 1024);
    return `${Number.isInteger(millions) ? millions : millions.toFixed(1)}M`;
  }
  return `${Math.round(tokens / 1024)}K`;
}

export function formatReasoningOptions(
  options: readonly ReasoningOption[] | null,
): string | null {
  if (options === null || options.length === 0) return null;
  for (const option of options) {
    if (option.type === 'effort' && option.values.length > 0) {
      return `推理标度 ${option.values.join('/')}`;
    }
  }
  for (const option of options) {
    if (option.type === 'toggle') {
      return '推理开关';
    }
  }
  return '推理';
}

export function priceStatusLabel(
  status: MetadataStatus | null | undefined,
): string {
  switch (status) {
    case 'verified':
      return '价格已核实';
    case 'third_party':
      return '第三方价格';
    case 'estimated':
      return '估算价格';
    case 'user_defined':
      return '自定义价格';
    default:
      return '价格待配置';
  }
}

export function metadataStatusLabel(
  status: MetadataStatus | null | undefined,
): string {
  switch (status) {
    case 'verified':
      return '已核实';
    case 'third_party':
      return '第三方';
    case 'estimated':
      return '估算';
    case 'user_defined':
      return '用户定义';
    default:
      return '未知';
  }
}

/** 模型次行摘要：API ID · 上下文/输出 · 价格状态 · 能力/推理。单行可截断。 */
export function formatModelMetaLine(
  model: ModelConfig,
  price: PriceEntry | null,
): string {
  const parts: string[] = [model.apiModelId];
  parts.push(
    `${formatContextWindow(model.contextWindowTokens)} / ${formatContextWindow(
      model.maxOutputTokens,
    )}`,
  );
  if (price !== null) {
    const symbol = price.currency === 'USD' ? '$' : '¥';
    parts.push(`${symbol}${price.inputPerMtok}/${symbol}${price.outputPerMtok}`);
  }
  parts.push(priceStatusLabel(price?.priceStatus ?? null));
  const reasoning = formatReasoningOptions(model.reasoningOptions);
  if (reasoning !== null) {
    parts.push(reasoning);
  } else {
    const capabilities: string[] = [];
    if (model.supportsImages) capabilities.push('图像');
    if (model.supportsTools) capabilities.push('工具');
    if (capabilities.length > 0) parts.push(capabilities.join('/'));
  }
  return parts.join(' · ');
}
