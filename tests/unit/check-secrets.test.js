const { afterEach, describe, expect, it } = require('@jest/globals');
const { spawnSync } = require('node:child_process');
const {
  mkdtempSync,
  mkdirSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} = require('node:fs');
const { tmpdir } = require('node:os');
const path = require('node:path');
const { pathToFileURL } = require('node:url');

const SCANNER_PATH = path.resolve(process.cwd(), 'scripts', 'check-secrets.mjs');
const temporaryRoots = [];

function createFixtureRoot() {
  const root = mkdtempSync(path.join(tmpdir(), 'jarvis-check-secrets-'));
  temporaryRoots.push(root);
  return root;
}

function writeFixture(root, relativePath, content) {
  const filePath = path.join(root, relativePath);
  mkdirSync(path.dirname(filePath), { recursive: true });
  writeFileSync(filePath, content);
  return filePath;
}

function runCli(root) {
  const child = spawnSync(process.execPath, [SCANNER_PATH, root], {
    encoding: 'utf8',
    maxBuffer: 4 * 1024 * 1024,
  });
  if (child.error) {
    throw child.error;
  }
  return {
    exitCode: child.status,
    output: `${child.stdout || ''}${child.stderr || ''}`,
  };
}

function runWithReadFailure(root, unreadableFile) {
  const moduleUrl = pathToFileURL(SCANNER_PATH).href;
  const code = `
    import { scanProject } from ${JSON.stringify(moduleUrl)};
    import * as nodeFs from 'node:fs/promises';
    import path from 'node:path';
    const root = ${JSON.stringify(root)};
    const unreadableFile = path.resolve(${JSON.stringify(unreadableFile)});
    const fsApi = {
      ...nodeFs,
      readFile: async (file, ...args) => {
        if (path.resolve(String(file)) === unreadableFile) {
          throw new Error('synthetic read failure');
        }
        return nodeFs.readFile(file, ...args);
      },
    };
    const result = await scanProject(root, { fsApi });
    console.log(JSON.stringify(result));
  `;
  const child = spawnSync(
    process.execPath,
    ['--input-type=module', '-e', code],
    { encoding: 'utf8', maxBuffer: 4 * 1024 * 1024 },
  );
  if (child.error) {
    throw child.error;
  }
  if (child.status !== 0) {
    throw new Error(`Injected scan process failed: ${child.stderr}`);
  }

  return JSON.parse(child.stdout.trim());
}

function runWithFullReadFailure(root, fullReadForbiddenFile) {
  const moduleUrl = pathToFileURL(SCANNER_PATH).href;
  const code = `
    import { scanProject } from ${JSON.stringify(moduleUrl)};
    import * as nodeFs from 'node:fs/promises';
    import path from 'node:path';
    const root = ${JSON.stringify(root)};
    const target = path.resolve(${JSON.stringify(fullReadForbiddenFile)});
    const fsApi = {
      ...nodeFs,
      readFile: async (file, ...args) => {
        if (path.resolve(String(file)) === target) {
          throw new Error('full readFile must not be used for oversized files');
        }
        return nodeFs.readFile(file, ...args);
      },
    };
    const result = await scanProject(root, { fsApi });
    console.log(JSON.stringify(result));
  `;
  const child = spawnSync(
    process.execPath,
    ['--input-type=module', '-e', code],
    { encoding: 'utf8', maxBuffer: 4 * 1024 * 1024 },
  );
  if (child.error) {
    throw child.error;
  }
  if (child.status !== 0) {
    throw new Error(`Injected scan process failed: ${child.stderr}`);
  }
  return JSON.parse(child.stdout.trim());
}

afterEach(() => {
  for (const root of temporaryRoots.splice(0)) {
    rmSync(root, { force: true, recursive: true });
  }
});

describe('check-secrets scanner', () => {
  it('detects required camelCase, snake_case, and kebab-case credential fields', () => {
    const root = createFixtureRoot();
    writeFixture(
      root,
      'src/provider.ts',
      [
        'const config = {',
        '  apiKey: "test-api-key-secret-123",',
        '  access_token: "test-access-secret-123",',
        '  privateKey: "test-private-secret-123",',
        '  signing_key: "test-signing-secret-123",',
        '  encryption-key: "test-encryption-secret-123",',
        '  secretKey: "test-secret-key-123",',
        '  customSecretValue: "test-custom-secret-123",',
        '  client_secret: "test-client-secret-123",',
        '  authorization: "test-auth-secret-123",',
        '  password: "test-password-secret-123",',
        '};',
      ].join('\n'),
    );

    const result = runCli(root);
    expect(result.exitCode).toBe(1);
    expect(result.output).toContain('[check-secrets] FAIL');
    expect(result.output).toContain('API key / secret assignment');
    expect(result.output).toContain('Private / signing / encryption key assignment');
    expect(result.output).toContain('Secret field assignment');
    expect(result.output).not.toContain('test-api-key-secret-123');
    expect(result.output).not.toContain('test-private-secret-123');
  });

  it('detects PascalCase sensitive fields without matching lookalike names', () => {
    const root = createFixtureRoot();
    writeFixture(
      root,
      'src/pascal-fields.ts',
      [
        'const PrivateKey = "test-private-value";',
        'const SigningKey = "test-signing-value";',
        'const EncryptionKey = "test-encryption-value";',
        'const SecretKey = "test-secret-value";',
        'const CustomSecretValue = "test-custom-value";',
        'const ClientSecret = "test-client-value";',
        'const AccessToken = "test-token-value";',
        'const monkey = "banana";',
        'const keyboard = "layout";',
        'const keynote = "meeting";',
        'const secretary = "staff";',
        'const messageCount = 8;',
        'const tokenCount = 3;',
      ].join('\n'),
    );

    const result = runCli(root);
    expect(result.exitCode).toBe(1);
    expect(result.output).toContain('[Private / signing / encryption key assignment]');
    expect(result.output).toContain('[Secret field assignment]');
    expect(result.output).toContain('[Token assignment]');
    expect(result.output).not.toContain('test-private-value');
    expect(result.output).not.toContain('banana');
  });

  it('detects OpenAI-style keys, Bearer values, and PEM headers in source', () => {
    const root = createFixtureRoot();
    writeFixture(
      root,
      'src/formats.ts',
      [
        'const key = "sk-fake-1234567890abcdef";',
        'const auth = "Bearer test-abcdefghijklmnopqrstuv";',
        'const pemHeader = "-----BEGIN PRIVATE KEY-----";',
      ].join('\n'),
    );

    const result = runCli(root);
    expect(result.exitCode).toBe(1);
    expect(result.output).toContain('[OpenAI-style API key]');
    expect(result.output).toContain('[Bearer token]');
    expect(result.output).toContain('[Private key block]');
    expect(result.output).not.toContain('sk-fake-1234567890abcdef');
    expect(result.output).not.toContain('Bearer test-abcdefghijklmnopqrstuv');
    expect(result.output).not.toContain('-----BEGIN PRIVATE KEY-----');
  });

  it('does not flag ordinary words or count fields containing key-like tokens', () => {
    const root = createFixtureRoot();
    writeFixture(
      root,
      'src/ordinary.ts',
      [
        'const fields = {',
        '  monkey: "banana",',
        '  keyboard: "layout",',
        '  keynote: "meeting",',
        '  secretary: "staff",',
        '  tokenCount: 3,',
        '  messageCount: 8,',
        '  keyCount: 2,',
        '};',
      ].join('\n'),
    );

    const result = runCli(root);
    expect(result.exitCode).toBe(0);
    expect(result.output).toContain('[check-secrets] PASS');
  });

  it('allows explicit test placeholders only inside test paths', () => {
    const root = createFixtureRoot();
    writeFixture(
      root,
      'tests/fixtures/credentials.test.ts',
      'const apiKey = "sk-test-fixture-key-1234567890";\nconst password = "test-password-fixture";',
    );

    const result = runCli(root);
    expect(result.exitCode).toBe(0);
    expect(result.output).toContain('[check-secrets] PASS');
  });

  it('allows explicit documentation placeholders only inside docs paths', () => {
    const root = createFixtureRoot();
    const docsExample = [
      'apiKey',
      ': ',
      '<provider-key>',
      '\n',
      'password',
      ': ',
      'example-password-value\n',
    ].join('');
    writeFixture(
      root,
      'docs/examples.md',
      docsExample,
    );

    const result = runCli(root);
    expect(result.exitCode).toBe(0);
    expect(result.output).toContain('[check-secrets] PASS');
  });

  it('does not let test-style placeholders bypass scans in production paths', () => {
    const root = createFixtureRoot();
    writeFixture(
      root,
      'src/provider.ts',
      'const apiKey = "sk-test-production-path-value-123456";\n',
    );

    const result = runCli(root);
    expect(result.exitCode).toBe(1);
    expect(result.output).toContain('[check-secrets] FAIL');
    expect(result.output).not.toContain('sk-test-production-path-value-123456');
  });

  it('does not globally allow PascalCase values ending in Key or Secret', () => {
    const root = createFixtureRoot();
    writeFixture(root, 'src/provider.ts', 'const privateKey = "test-ProviderSecretKey";\n');

    const result = runCli(root);
    expect(result.exitCode).toBe(1);
    expect(result.output).toContain('[check-secrets] FAIL');
  });

  it('reports unreadable source files as INCOMPLETE, never PASS', () => {
    const root = createFixtureRoot();
    const unreadableFile = writeFixture(root, 'src/unreadable.ts', 'const safe = 1;\n');
    const result = runWithReadFailure(root, unreadableFile);

    expect(result.status).toBe('INCOMPLETE');
    expect(result.incomplete).toContainEqual({
      path: 'src/unreadable.ts',
      reason: 'read-failed',
    });
  });

  it('reports oversized text source files as INCOMPLETE', () => {
    const root = createFixtureRoot();
    writeFixture(
      root,
      'src/large.ts',
      Buffer.alloc(2 * 1024 * 1024 + 1, 'a'),
    );

    const result = runCli(root);
    expect(result.exitCode).toBe(2);
    expect(result.output).toContain('[check-secrets] INCOMPLETE');
    expect(result.output).toContain('text-file-over-size-limit');
  });

  it('skips an allowlisted binary extension with a recorded reason', () => {
    const root = createFixtureRoot();
    writeFixture(root, 'assets/icon.png', Buffer.from([0, 1, 2, 3]));

    const result = runCli(root);
    expect(result.exitCode).toBe(0);
    expect(result.output).toContain('assets/icon.png [allowlisted-binary-extension]');
    expect(result.output).toContain('[check-secrets] PASS');
  });

  it('scans the scanner itself without self-triggering', () => {
    const result = runCli(path.dirname(SCANNER_PATH));
    expect(result.exitCode).toBe(0);
    expect(result.output).toContain('[check-secrets] PASS');
  });
});

describe('check-secrets scanner: credential files and binary handling', () => {
  it('scans a .jme_token file and reports its secret, never skips it', () => {
    const root = createFixtureRoot();
    writeFixture(root, 'data/.jme_token', 'token = "live-jme-token-value-123456"\n');

    const result = runCli(root);
    expect(result.exitCode).toBe(1);
    expect(result.output).toContain('data/.jme_token');
    expect(result.output).toContain('[Token assignment]');
    expect(result.output).not.toContain('binary-content-detected');
    expect(result.output).not.toContain('live-jme-token-value-123456');
  });

  it('scans a .env file and reports its secret', () => {
    const root = createFixtureRoot();
    writeFixture(root, '.env', 'JME_API_TOKEN=live-env-token-value-123456\n');

    const result = runCli(root);
    expect(result.exitCode).toBe(1);
    expect(result.output).toContain('.env');
    expect(result.output).toContain('[Token assignment]');
    expect(result.output).not.toContain('live-env-token-value-123456');
  });

  it('reports a .jme_token with binary content as INCOMPLETE, never skips it', () => {
    const root = createFixtureRoot();
    writeFixture(root, 'data/.jme_token', Buffer.from([0x74, 0x6f, 0x00, 0x6e]));

    const result = runCli(root);
    expect(result.exitCode).toBe(2);
    expect(result.output).toContain('binary-content-in-sensitive-file');
    expect(result.output).toContain('[check-secrets] INCOMPLETE');
  });

  it('reports an oversized sensitive file as INCOMPLETE, never skips it', () => {
    const root = createFixtureRoot();
    writeFixture(root, 'data/.env', Buffer.alloc(2 * 1024 * 1024 + 1, 'a'));

    const result = runCli(root);
    expect(result.exitCode).toBe(2);
    expect(result.output).toContain('text-file-over-size-limit');
    expect(result.output).toContain('[check-secrets] INCOMPLETE');
  });

  it('skips Python bytecode by extension without reading it', () => {
    const root = createFixtureRoot();
    writeFixture(
      root,
      'jme/app/__pycache__/config.cpython-313.pyc',
      Buffer.from([0, 1, 2, 3]),
    );

    const result = runCli(root);
    expect(result.exitCode).toBe(0);
    expect(result.output).toContain(
      'jme/app/__pycache__/config.cpython-313.pyc [allowlisted-binary-extension]',
    );
    expect(result.output).toContain('[check-secrets] PASS');
  });

  it('skips an extensionless binary blob by content detection', () => {
    const root = createFixtureRoot();
    writeFixture(root, 'jme/data/models/blobs/9e/abc123', Buffer.from([0, 1, 2, 3]));

    const result = runCli(root);
    expect(result.exitCode).toBe(0);
    expect(result.output).toContain('[binary-content-detected]');
    expect(result.output).toContain('[check-secrets] PASS');
  });

  it('sniffs only a prefix of an oversized binary blob', () => {
    const root = createFixtureRoot();
    const blobPath = writeFixture(
      root,
      'jme/data/models/blobs/9e/huge',
      Buffer.alloc(2 * 1024 * 1024 + 1, 0),
    );

    const result = runWithFullReadFailure(root, blobPath);
    expect(result.status).toBe('PASS');
    expect(result.skippedFiles).toContainEqual({
      path: 'jme/data/models/blobs/9e/huge',
      reason: 'binary-content-detected',
    });
    expect(result.unscannedTextFiles).toBe(0);
  });

  it('follows a symlink to a binary blob and skips it safely', () => {
    const root = createFixtureRoot();
    const blobPath = path.join(root, 'models', 'blobs', 'abc');
    mkdirSync(path.dirname(blobPath), { recursive: true });
    writeFileSync(blobPath, Buffer.from([0, 1, 2, 3]));
    try {
      symlinkSync(blobPath, path.join(root, 'models', 'config.json'));
    } catch {
      // Windows without developer mode may refuse symlinks; skip cleanly.
      return;
    }

    const result = runCli(root);
    expect(result.exitCode).toBe(0);
    expect(result.output).toContain('[binary-content-detected]');
    expect(result.output).not.toContain('symbolic-link-not-followed');
    expect(result.output).toContain('[check-secrets] PASS');
  });

  it('skips an unreadable runtime lock file with a precise reason', () => {
    const root = createFixtureRoot();
    const lockPath = writeFixture(root, 'data/qdrant/.lock', 'busy\n');
    const result = runWithReadFailure(root, lockPath);

    expect(result.status).toBe('PASS');
    expect(result.skippedFiles).toContainEqual({
      path: 'data/qdrant/.lock',
      reason: 'runtime-lock-file',
    });
    expect(result.unscannedTextFiles).toBe(0);
  });

  it('reports zero unscanned text files in the summary when the tree is clean', () => {
    const root = createFixtureRoot();
    writeFixture(root, 'src/safe.ts', 'const value = 1;\n');
    writeFixture(root, 'assets/icon.png', Buffer.from([0, 1, 2, 3]));

    const result = runCli(root);
    expect(result.exitCode).toBe(0);
    expect(result.output).toContain('unscanned text 0');
    expect(result.output).toContain('[check-secrets] PASS');
  });
});
