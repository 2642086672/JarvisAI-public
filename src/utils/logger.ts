import { redact, redactValue } from '@/utils/redact';

export type LogLevel = 'debug' | 'info' | 'warn' | 'error';

const MAX_MESSAGE_LENGTH = 300;

function truncate(value: string): string {
  return value.length > MAX_MESSAGE_LENGTH
    ? `${value.slice(0, MAX_MESSAGE_LENGTH)}…`
    : value;
}

function safeStringify(value: unknown): string {
  try {
    const json = JSON.stringify(value);
    return json === undefined ? '[undefined]' : json;
  } catch {
    return '[Unserializable]';
  }
}

function serializeMeta(meta: unknown): string | undefined {
  if (meta === undefined) {
    return undefined;
  }

  try {
    const redacted = redactValue(meta);
    const serialized =
      typeof redacted === 'string' ? redacted : safeStringify(redacted);
    return truncate(redact(serialized));
  } catch {
    // Never fall back to the original value: it may contain credentials.
    return '[Unserializable]';
  }
}

function write(level: LogLevel, message: string, meta?: unknown): void {
  if (!__DEV__) {
    return;
  }

  const safeMessage = truncate(redact(message));
  const safeMeta = serializeMeta(meta);
  const prefix = `[JarvisAI:${level}]`;

  if (safeMeta !== undefined) {
    console[level](prefix, safeMessage, safeMeta);
  } else {
    console[level](prefix, safeMessage);
  }
}

/**
 * The only application module allowed to call console.*.
 * Production builds are silent; callers must never pass raw credentials.
 */
export const logger = {
  debug(message: string, meta?: unknown): void {
    write('debug', message, meta);
  },
  info(message: string, meta?: unknown): void {
    write('info', message, meta);
  },
  warn(message: string, meta?: unknown): void {
    write('warn', message, meta);
  },
  error(message: string, meta?: unknown): void {
    write('error', message, meta);
  },
};
