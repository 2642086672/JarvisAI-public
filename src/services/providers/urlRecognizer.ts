import { getCatalogEntry } from './providerCatalog';

/**
 * API Base URL 本地识别（T1.6.2）。
 *
 * 约束：
 * - 纯本地规则，不发任何网络请求；
 * - 不会把 API Key 拼进 URL（本模块只接收 URL 字符串）；
 * - 本机/内网/代理域名一律不认定为官方服务商；
 * - 识别只推荐预设，不代表接口一定可用，也不能替代连接测试。
 */

export type RecognitionStatus = 'recognized' | 'possible' | 'unrecognized';

export interface RecognitionCandidate {
  presetKey: string;
  displayName: string;
  /** 命中原因（用于 UI 解释，不做承诺）。 */
  reason: string;
}

export interface RecognitionResult {
  status: RecognitionStatus;
  /** 规范化后的 URL；无法解析时为原输入 trim 后的文本。 */
  normalizedUrl: string;
  hostname: string | null;
  candidates: RecognitionCandidate[];
  notes: string[];
  isLocalOrProxy: boolean;
}

interface HostRule {
  presetKey: string;
  hostPattern: RegExp;
  brand: string;
}

/** 官方主机规则：只匹配明确的官方域名（含子域）。 */
const OFFICIAL_HOST_RULES: readonly HostRule[] = [
  { presetKey: 'openai', hostPattern: /^api\.openai\.com$/i, brand: 'openai' },
  { presetKey: 'deepseek', hostPattern: /^api\.deepseek\.com$/i, brand: 'deepseek' },
  { presetKey: 'glm', hostPattern: /^open\.bigmodel\.cn$/i, brand: 'bigmodel' },
  { presetKey: 'kimi', hostPattern: /^api\.moonshot\.(cn|ai)$/i, brand: 'moonshot' },
  { presetKey: 'minimax', hostPattern: /^api\.minimaxi?\.(chat|com)$/i, brand: 'minimax' },
  {
    presetKey: 'qwen',
    hostPattern: /^dashscope(-intl)?\.aliyuncs\.com$/i,
    brand: 'dashscope',
  },
  {
    presetKey: 'gemini',
    hostPattern: /^generativelanguage\.googleapis\.com$/i,
    brand: 'gemini',
  },
  { presetKey: 'anthropic', hostPattern: /^api\.anthropic\.com$/i, brand: 'anthropic' },
  {
    presetKey: 'volcengine',
    hostPattern: /^ark\.[a-z0-9-]+\.volces\.com$/i,
    brand: 'volces',
  },
];

/** 品牌关键词 → 预设（用于“可能识别”，不承诺是官方）。 */
const BRAND_KEYWORDS: readonly { pattern: RegExp; presetKey: string }[] = [
  { pattern: /openai/i, presetKey: 'openai' },
  { pattern: /deepseek/i, presetKey: 'deepseek' },
  { pattern: /(bigmodel|zhipu|glm)/i, presetKey: 'glm' },
  { pattern: /(moonshot|kimi)/i, presetKey: 'kimi' },
  { pattern: /minimax/i, presetKey: 'minimax' },
  { pattern: /(dashscope|qwen|aliyun)/i, presetKey: 'qwen' },
  { pattern: /(generativelanguage|gemini)/i, presetKey: 'gemini' },
  { pattern: /(anthropic|claude)/i, presetKey: 'anthropic' },
  { pattern: /(volces|volcengine|ark)/i, presetKey: 'volcengine' },
];

const LOCAL_HOST_PATTERN =
  /^(localhost|127(\.\d{1,3}){3}|0\.0\.0\.0|::1|\[::1\])$/i;
const PRIVATE_IP_PATTERN =
  /^(10(\.\d{1,3}){3}|192\.168(\.\d{1,3}){2}|172\.(1[6-9]|2\d|3[01])(\.\d{1,3}){2})$/;
const LOCAL_SUFFIX_PATTERN = /(\.local|\.lan|\.internal|\.home)$/i;
const PROXY_HINT_PATTERN =
  /(proxy|gateway|relay|mirror|oneapi|newapi|api2d|closeai|worker|cf-|ngrok|tunnel)/i;

function normalize(raw: string): { url: URL | null; text: string } {
  const trimmed = raw.trim();
  if (trimmed.length === 0) {
    return { url: null, text: '' };
  }
  const withScheme = /^[a-z][a-z0-9+.-]*:\/\//i.test(trimmed)
    ? trimmed
    : `https://${trimmed}`;
  try {
    return { url: new URL(withScheme), text: withScheme };
  } catch {
    return { url: null, text: trimmed };
  }
}

function candidate(presetKey: string, reason: string): RecognitionCandidate {
  const entry = getCatalogEntry(presetKey);
  return {
    presetKey,
    displayName: entry?.displayName ?? presetKey,
    reason,
  };
}

export function recognizeProviderUrl(raw: string): RecognitionResult {
  const { url, text } = normalize(raw);
  const notes: string[] = [];

  if (url === null) {
    return {
      status: 'unrecognized',
      normalizedUrl: text,
      hostname: null,
      candidates: [],
      notes: ['无法解析为有效 URL；请按自定义服务商填写。'],
      isLocalOrProxy: false,
    };
  }

  const hostname = url.hostname;
  const isLocal =
    LOCAL_HOST_PATTERN.test(hostname) ||
    PRIVATE_IP_PATTERN.test(hostname) ||
    LOCAL_SUFFIX_PATTERN.test(hostname);
  const isProxyHint = PROXY_HINT_PATTERN.test(hostname) || PROXY_HINT_PATTERN.test(url.pathname);

  if (isLocal) {
    notes.push('本机 / 内网地址，不会按官方服务商处理；请使用自定义预设。');
    return {
      status: 'unrecognized',
      normalizedUrl: text,
      hostname,
      candidates: [candidate('custom_openai', '本机/内网地址 → 自定义')],
      notes,
      isLocalOrProxy: true,
    };
  }

  const official = OFFICIAL_HOST_RULES.find((rule) =>
    rule.hostPattern.test(hostname),
  );
  if (official !== undefined && !isProxyHint) {
    notes.push('已识别为官方域名；接口可用性仍需通过连接测试确认。');
    return {
      status: 'recognized',
      normalizedUrl: text,
      hostname,
      candidates: [candidate(official.presetKey, '官方域名')],
      notes,
      isLocalOrProxy: false,
    };
  }

  const brandMatches = BRAND_KEYWORDS.filter((rule) =>
    rule.pattern.test(hostname),
  ).map((rule) =>
    candidate(rule.presetKey, '域名包含品牌关键词，可能为代理或镜像'),
  );

  if (brandMatches.length > 0) {
    notes.push(
      '识别到品牌关键词，但域名不是官方地址；可能是代理/反向代理，请自行确认。',
    );
    return {
      status: 'possible',
      normalizedUrl: text,
      hostname,
      candidates: brandMatches,
      notes,
      isLocalOrProxy: isProxyHint,
    };
  }

  if (isProxyHint) {
    notes.push('地址看起来像代理/网关服务；按自定义 OpenAI-compatible 处理。');
  } else {
    notes.push('未匹配到已知服务商；按自定义 OpenAI-compatible 处理。');
  }
  return {
    status: 'unrecognized',
    normalizedUrl: text,
    hostname,
    candidates: [candidate('custom_openai', '自定义 OpenAI-compatible')],
    notes,
    isLocalOrProxy: isProxyHint,
  };
}
