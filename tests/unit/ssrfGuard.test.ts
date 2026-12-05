import { describe, expect, it } from '@jest/globals';
import {
  assertPublicHttpUrl,
  BlockedUrlError,
  isBlockedHostname,
} from '@/services/tools/ssrfGuard';

/**
 * AGENT-TOOLS-01：SSRF 红线测试。
 * web_fetch 必须先拦截全部内网 / 本机 / 保留地址，再发请求。
 */

describe('assertPublicHttpUrl', () => {
  it.each([
    'https://example.com/news',
    'http://example.com:8080/a?b=1',
    'https://www.wikipedia.org/wiki/Jarvis',
    'https://8.8.8.8/dns',
  ])('允许公网地址 %s', (url) => {
    expect(() => assertPublicHttpUrl(url)).not.toThrow();
  });

  it.each([
    'http://localhost/',
    'http://localhost:8777/api',
    'http://LOCALHOST./',
    'http://127.0.0.1:8777/',
    'http://127.1/',
    'http://127.0.0.53/',
    'http://0.0.0.0/',
    'http://10.0.0.1/',
    'http://10.255.255.255/',
    'http://172.16.0.1/',
    'http://172.31.255.255/',
    'http://192.168.1.243:8777/',
    'http://169.254.169.254/latest/meta-data',
    'http://100.64.0.1/',
    'http://2130706433/',
    'http://0x7f000001/',
    'http://[::1]/',
    'http://[::]/',
    'http://[fd00::1]/',
    'http://[fe80::1]/',
    'http://[::ffff:192.168.1.1]/',
    'http://jme/',
    'http://printer.local/',
    'http://foo.local./',
    'http://router.internal/',
    'http://nas.lan/',
    'http://127.0.0.1.nip.io/',
    'http://192-168-1-1.sslip.io/',
    'http://10.0.0.1.xip.io/',
    'http://api.localtest.me/',
    'http://app.lvh.me/',
    'http://169.254.169.254.example.com/',
    'http://svc-172-16-0-5.example.org/',
    'ftp://example.com/file',
    'file:///etc/passwd',
    'javascript:alert(1)',
    'https://user:pass@example.com/',
    'not a url',
    '',
  ])('拦截内网 / 本机 / 非 http(s) 目标 %s', (url) => {
    expect(() => assertPublicHttpUrl(url)).toThrow(BlockedUrlError);
  });

  it('isBlockedHostname 对 IPv4 简写与 IPv6 私有段返回 true', () => {
    expect(isBlockedHostname('192.168.0.1')).toBe(true);
    expect(isBlockedHostname('[fe80::abcd]')).toBe(true);
    expect(isBlockedHostname('example.com')).toBe(false);
    expect(isBlockedHostname('1.1.1.1')).toBe(false);
  });
});