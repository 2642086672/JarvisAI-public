import { describe, expect, it } from '@jest/globals';
import { REDACTED, redact, redactValue } from '@/utils/redact';

const REQUIRED_SENSITIVE_KEYS = [
  'apiKey',
  'api_key',
  'api-key',
  'accessToken',
  'access_token',
  'access-token',
  'refreshToken',
  'refresh_token',
  'refresh-token',
  'privateKey',
  'private_key',
  'private-key',
  'signingKey',
  'signing_key',
  'signing-key',
  'encryptionKey',
  'encryption_key',
  'encryption-key',
  'secretKey',
  'secret_key',
  'secret-key',
  'customSecretValue',
  'custom_secret_value',
  'custom-secret-value',
  'clientSecret',
  'client_secret',
  'client-secret',
  'authorization',
  'token',
  'secret',
  'password',
  'passwd',
  'pwd',
  'credential',
] as const;

function asRecord(value: unknown): Record<string, unknown> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    throw new Error('expected an object');
  }
  return value as Record<string, unknown>;
}

function asArray(value: unknown): unknown[] {
  if (!Array.isArray(value)) {
    throw new Error('expected an array');
  }
  return value;
}

describe('redact', () => {
  it('redacts OpenAI-style keys', () => {
    expect(redact('key=sk-test-1234567890abcdef')).toBe('key=sk-***');
  });

  it('redacts Bearer tokens', () => {
    expect(redact('Authorization: Bearer test-token-1234567890')).toBe(
      'Authorization=[REDACTED]',
    );
  });

  it('redacts long hexadecimal strings', () => {
    expect(redact('digest 0123456789abcdef0123456789abcdef')).toBe(
      'digest ***',
    );
  });

  it('redacts sensitive field assignments in plain strings', () => {
    expect(redact('api_key=test-api-key-value')).toBe(
      'api_key=[REDACTED]',
    );
    expect(redact('password: "test-password"')).toBe(
      'password=[REDACTED]',
    );
    expect(redact('Authorization: Basic test-authorization')).toBe(
      'Authorization=[REDACTED]',
    );
    expect(redact('token: test-token')).toBe('token=[REDACTED]');
    expect(redact('password: test-password with spaces')).toBe(
      'password=[REDACTED]',
    );
    expect(redact('privateKey: test-private-key-value')).toBe(
      'privateKey=[REDACTED]',
    );
    expect(redact('custom_secret_value=test-custom-secret-value')).toBe(
      'custom_secret_value=[REDACTED]',
    );
  });

  it('keeps ordinary text unchanged', () => {
    expect(redact('P1 基础工程，不包含真实密钥。')).toBe(
      'P1 基础工程，不包含真实密钥。',
    );
  });
});

describe('redactValue', () => {
  it('redacts every required sensitive field name', () => {
    const input = Object.fromEntries(
      REQUIRED_SENSITIVE_KEYS.map((key) => [key, `test-${key}`]),
    );
    const output = asRecord(redactValue(input));

    for (const key of REQUIRED_SENSITIVE_KEYS) {
      expect(output[key]).toBe(REDACTED);
    }
  });

  it('redacts compound provider-specific field names', () => {
    const output = asRecord(
      redactValue({
        providerApiKey: 'test-provider-api-key',
        customSecret: 'test-custom-secret',
        authToken: 'test-auth-token',
        credentialValue: 'test-credential-value',
        tokenCount: 3,
        safe: 'visible',
      }),
    );

    expect(output.providerApiKey).toBe(REDACTED);
    expect(output.customSecret).toBe(REDACTED);
    expect(output.authToken).toBe(REDACTED);
    expect(output.credentialValue).toBe(REDACTED);
    expect(output.tokenCount).toBe(3);
    expect(output.safe).toBe('visible');
  });

  it('does not redact ordinary words that only contain similar characters', () => {
    const text =
      'monkey=banana keyboard=layout keynote=meeting secretary=staff';
    expect(redact(text)).toBe(text);

    const output = asRecord(
      redactValue({
        monkey: 'banana',
        keyboard: 'layout',
        keynote: 'meeting',
        secretary: 'staff',
        tokenCount: 3,
        messageCount: 8,
        keyCount: 2,
      }),
    );
    expect(output).toEqual({
      monkey: 'banana',
      keyboard: 'layout',
      keynote: 'meeting',
      secretary: 'staff',
      tokenCount: 3,
      messageCount: 8,
      keyCount: 2,
    });
  });

  it('fully removes PEM private-key headers, bodies, and footers', () => {
    const pem = [
      'prefix',
      '-----BEGIN PRIVATE KEY-----',
      'test-private-key-body-must-not-leak',
      '-----END PRIVATE KEY-----',
      'suffix',
    ].join('\n');
    const output = redact(pem);

    expect(output).toContain('[REDACTED] PEM private key');
    expect(output).toContain('prefix');
    expect(output).toContain('suffix');
    expect(output).not.toContain('BEGIN PRIVATE KEY');
    expect(output).not.toContain('test-private-key-body-must-not-leak');
    expect(output).not.toContain('END PRIVATE KEY');
  });

  it('fails closed on an unterminated PEM private-key block', () => {
    const input =
      'prefix\n-----BEGIN RSA PRIVATE KEY-----\nprivate-key-body-until-eof';
    const output = redact(input);

    expect(output).toBe('prefix\n[REDACTED] PEM private key');
    expect(output).not.toContain('private-key-body-until-eof');
  });

  it('redacts nested objects, arrays, and credential-shaped strings', () => {
    const output = asRecord(
      redactValue({
        safe: 'visible',
        nested: {
          apiKey: 'test-nested-api-key',
          safe: 'nested-visible',
        },
        list: [
          { password: 'test-password' },
          'Bearer test-token-1234567890',
          'sk-test-1234567890abcdef',
        ],
      }),
    );

    expect(output.safe).toBe('visible');
    expect(asRecord(output.nested).apiKey).toBe(REDACTED);
    expect(asRecord(output.nested).safe).toBe('nested-visible');

    const list = asArray(output.list);
    expect(asRecord(list[0]).password).toBe(REDACTED);
    expect(list[1]).toBe('Bearer ***');
    expect(list[2]).toBe('sk-***');
  });

  it('does not expose RegExp source text', () => {
    expect(redactValue(/test-secret/)).toBe('[RegExp]');
  });

  it('does not throw on circular references', () => {
    const input: Record<string, unknown> = {
      token: 'test-circular-token',
    };
    input.self = input;

    const output = asRecord(redactValue(input));

    expect(output.token).toBe(REDACTED);
    expect(output.self).toBe('[Circular]');
  });

  it('sanitizes Error objects without exposing messages', () => {
    const output = asRecord(
      redactValue(new Error('request failed sk-test-1234567890abcdef')),
    );

    expect(output.name).toBe('Error');
    expect(output.message).toBe('request failed sk-***');
    expect(JSON.stringify(output)).not.toContain('sk-test-1234567890abcdef');
  });

  it('returns a safe marker when object access throws', () => {
    const input: Record<string, unknown> = {};
    Object.defineProperty(input, 'payload', {
      enumerable: true,
      get() {
        throw new Error('getter failed with test-secret');
      },
    });

    const output = redactValue(input);

    expect(output).toBe('[Unserializable]');
    expect(JSON.stringify(output)).not.toContain('getter failed');
  });

  it('returns a safe marker when a Proxy getPrototypeOf trap throws', () => {
    const proxy = new Proxy(
      { apiKey: 'test-proxy-secret' },
      {
        getPrototypeOf() {
          throw new Error('prototype trap test-proxy-secret');
        },
      },
    );

    expect(redactValue(proxy)).toBe('[Unserializable]');
  });

  it('returns a safe marker when a Proxy ownKeys trap throws', () => {
    const proxy = new Proxy(
      { safe: 'visible' },
      {
        ownKeys() {
          throw new Error('ownKeys trap test-proxy-secret');
        },
      },
    );

    expect(redactValue(proxy)).toBe('[Unserializable]');
  });

  it('returns a safe marker when a Proxy getOwnPropertyDescriptor trap throws', () => {
    const proxy = new Proxy(
      { safe: 'visible' },
      {
        getOwnPropertyDescriptor() {
          throw new Error('descriptor trap test-proxy-secret');
        },
      },
    );

    expect(redactValue(proxy)).toBe('[Unserializable]');
  });

  it('returns a safe marker when a Proxy get trap throws', () => {
    const proxy = new Proxy(
      { safe: 'visible' },
      {
        get(target, property, receiver) {
          if (property === 'safe') {
            throw new Error('get trap test-proxy-secret');
          }
          return Reflect.get(target, property, receiver);
        },
      },
    );

    expect(redactValue(proxy)).toBe('[Unserializable]');
  });

  it('contains nested Proxy failures without leaking adjacent values', () => {
    const nestedProxy = new Proxy(
      { safe: 'test-nested-proxy-secret' },
      {
        ownKeys() {
          throw new Error('nested ownKeys trap test-nested-proxy-secret');
        },
      },
    );
    const output = asRecord(redactValue({ visible: 'safe text', nestedProxy }));

    expect(output.visible).toBe('safe text');
    expect(output.nestedProxy).toBe('[Unserializable]');
    expect(JSON.stringify(output)).not.toContain('test-nested-proxy-secret');
  });
});
