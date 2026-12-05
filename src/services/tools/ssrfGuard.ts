/**
 * AGENT-TOOLS-01：SSRF / 内网防护。
 *
 * `web_fetch` 只允许 http(s)，并在每一跳（含重定向）拒绝：
 * - localhost、单标签主机名、*.local / *.lan / *.internal 等内网后缀；
 * - 全部私有、回环、链路本地、CGNAT、保留与组播 IPv4；
 * - 非全局单播 IPv6、IPv4 映射/兼容 IPv6、6to4 与 Teredo。
 *
 * 说明：RN 运行期没有同步 DNS 解析能力，因此域名解析到内网 IP 的
 * DNS rebinding 无法在本层完全消除；本层通过「拒绝单标签主机 +
 * 逐跳复检 + 不跟随脚本重定向」把可达面压到最小，并由只读审查复核。
 */

export class BlockedUrlError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'BlockedUrlError';
  }
}

const BLOCKED_HOSTNAMES = new Set([
  'localhost',
  'localhost.localdomain',
  'ip6-localhost',
  'ip6-loopback',
  'broadcasthost',
]);

const BLOCKED_HOST_SUFFIXES = [
  '.localhost',
  '.local',
  '.lan',
  '.internal',
  '.intranet',
  '.corp',
  '.home',
  '.home.arpa',
  '.localdomain',
  // 泛解析 / 本机回环测试域名（常被用于绕过字面量 IP 校验）
  '.nip.io',
  '.sslip.io',
  '.xip.io',
  '.localtest.me',
  '.lvh.me',
  '.vcap.me',
  '.traefik.me',
];

const IPV4_LITERAL = /^\d{1,3}(?:\.\d{1,3}){3}$/;
const EMBEDDED_IPV4_PATTERN =
  /(?:^|[.-])(\d{1,3})(?:\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})|-(\d{1,3})-(\d{1,3})-(\d{1,3}))(?=$|[.-])/g;

/** 读取 URL 主机名（去掉 IPv6 方括号与末尾点，统一小写）。 */
export function normalizedHostname(url: URL): string {
  return url.hostname.replace(/^\[|\]$/g, '').replace(/\.$/, '').toLowerCase();
}

export function isBlockedIpv4(host: string): boolean {
  if (!IPV4_LITERAL.test(host)) {
    return true;
  }
  const parts = host.split('.').map((part) => Number(part));
  const [a, b, c] = parts;
  if (
    parts.length !== 4 ||
    a === undefined ||
    b === undefined ||
    c === undefined ||
    parts.some((part) => !Number.isInteger(part) || part < 0 || part > 255)
  ) {
    return true;
  }
  if (a === 0) return true; // 0.0.0.0/8
  if (a === 10) return true; // 10/8
  if (a === 127) return true; // 127/8 loopback
  if (a === 169 && b === 254) return true; // 169.254/16 link-local
  if (a === 172 && b >= 16 && b <= 31) return true; // 172.16/12
  if (a === 192 && b === 168) return true; // 192.168/16
  if (a === 100 && b >= 64 && b <= 127) return true; // 100.64/10 CGNAT
  if (a === 192 && b === 0 && c === 0) return true; // 192.0.0.0/24
  if (a === 192 && b === 0 && c === 2) return true; // TEST-NET-1
  if (a === 198 && (b === 18 || b === 19)) return true; // 198.18/15
  if (a === 198 && b === 51 && c === 100) return true; // TEST-NET-2
  if (a === 203 && b === 0 && c === 113) return true; // TEST-NET-3
  if (a >= 224) return true; // multicast + reserved + broadcast
  return false;
}

function firstHextet(host: string): number | null {
  const first = host.split(':', 1)[0] ?? '';
  if (first.length === 0) {
    // 以 "::" 开头：值为 0（未指定 / 回环 / 兼容地址）。
    return 0;
  }
  const value = Number.parseInt(first, 16);
  return Number.isNaN(value) ? null : value;
}

export function isBlockedIpv6(host: string): boolean {
  const lower = host.toLowerCase();
  // IPv4 映射 / 兼容 / NAT64 一律拒绝（存在绕过私有段检查的历史问题）。
  if (
    lower.includes('::ffff:') ||
    lower.startsWith('::') ||
    lower.startsWith('64:ff9b:')
  ) {
    return true;
  }
  const head = firstHextet(lower);
  if (head === null) {
    return true;
  }
  // 仅允许 2000::/3 全局单播，再排除文档 / 6to4 / Teredo。
  if (head < 0x2000 || head > 0x3fff) {
    return true;
  }
  if (head === 0x2001 && /^2001:(?:0{0,4}:|db8:)/.test(lower)) {
    return true; // Teredo 2001::/32 与文档 2001:db8::/32
  }
  if (head === 0x2002) {
    return true; // 6to4
  }
  return false;
}

function hasEmbeddedBlockedIpv4(host: string): boolean {
  EMBEDDED_IPV4_PATTERN.lastIndex = 0;
  let match = EMBEDDED_IPV4_PATTERN.exec(host);
  while (match !== null) {
    const a = match[1];
    const b = match[2] ?? match[5];
    const c = match[3] ?? match[6];
    const d = match[4] ?? match[7];
    if (a !== undefined && b !== undefined && c !== undefined && d !== undefined) {
      const octets = [Number(a), Number(b), Number(c), Number(d)];
      if (
        octets.every((octet) => Number.isInteger(octet) && octet >= 0 && octet <= 255) &&
        isBlockedIpv4(`${a}.${b}.${c}.${d}`)
      ) {
        return true;
      }
    }
    if (match.index === EMBEDDED_IPV4_PATTERN.lastIndex) {
      EMBEDDED_IPV4_PATTERN.lastIndex += 1;
    }
    match = EMBEDDED_IPV4_PATTERN.exec(host);
  }
  return false;
}

export function isBlockedHostname(rawHost: string): boolean {
  const host = rawHost.replace(/^\[|\]$/g, '').replace(/\.$/, '').toLowerCase();
  if (host.length === 0) {
    return true;
  }
  if (BLOCKED_HOSTNAMES.has(host)) {
    return true;
  }
  if (BLOCKED_HOST_SUFFIXES.some((suffix) => host.endsWith(suffix))) {
    return true;
  }
  if (host.includes(':')) {
    return isBlockedIpv6(host);
  }
  if (IPV4_LITERAL.test(host)) {
    return isBlockedIpv4(host);
  }
  if (hasEmbeddedBlockedIpv4(host)) {
    return true;
  }
  // 单标签主机名可能是 mDNS / NetBIOS / 内网短名，直接拒绝。
  if (!host.includes('.')) {
    return true;
  }
  return false;
}

/**
 * 校验并返回可安全抓取的 URL。任何不满足条件的目标都抛 BlockedUrlError。
 */
export function assertPublicHttpUrl(raw: string): URL {
  const trimmed = raw.trim();
  if (trimmed.length === 0) {
    throw new BlockedUrlError('URL 不能为空。');
  }
  let url: URL;
  try {
    url = new URL(trimmed);
  } catch {
    throw new BlockedUrlError('URL 无法解析，只支持完整的 http(s) 地址。');
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    throw new BlockedUrlError('只允许 http:// 或 https:// 地址。');
  }
  if (url.username.length > 0 || url.password.length > 0) {
    throw new BlockedUrlError('URL 不得包含用户名或密码。');
  }
  if (isBlockedHostname(url.hostname)) {
    throw new BlockedUrlError(
      '已拦截内网 / 本机 / 保留地址：仅允许访问公网 http(s) 页面。',
    );
  }
  return url;
}

/** 响应式复检：某些运行时会自动跟随重定向，最终 response.url 才是真实目标。 */
export function isResponseUrlAllowed(finalUrl: string | null | undefined): boolean {
  if (finalUrl === undefined || finalUrl === null || finalUrl.trim().length === 0) {
    return true;
  }
  try {
    assertPublicHttpUrl(finalUrl);
    return true;
  } catch {
    return false;
  }
}