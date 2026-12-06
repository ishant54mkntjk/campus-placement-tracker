import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  createLogger,
  redactValue,
} from '../../../backend/src/shared/logger/logger.js';

describe('structured logger and redaction', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('filters log levels below configured threshold', () => {
    const logSpy = vi.spyOn(console, 'log').mockImplementation(() => {});
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});

    const logger = createLogger('warn');
    logger.debug('debug skipped');
    logger.info('info skipped');
    logger.warn('warn logged', { attempt: 1 });
    logger.error('error logged', { error: new Error('boom') });

    expect(logSpy).not.toHaveBeenCalled();
    expect(warnSpy).toHaveBeenCalledTimes(1);
    expect(errorSpy).toHaveBeenCalledTimes(1);
  });

  it('emits debug and info JSON logs when threshold allows', () => {
    const logSpy = vi.spyOn(console, 'log').mockImplementation(() => {});
    const logger = createLogger('debug');
    logger.debug('dbg');
    logger.info('inf', { items: [1, 'two', true, null] });
    expect(logSpy).toHaveBeenCalledTimes(2);
    const parsed = JSON.parse(String(logSpy.mock.calls[1]?.[0])) as Record<
      string,
      unknown
    >;
    expect(parsed.level).toBe('info');
    expect(parsed.message).toBe('inf');
  });

  it('handles circular references and Error instances safely', () => {
    const circular: Record<string, unknown> = { ok: true };
    circular.self = circular;
    const arr: unknown[] = [];
    arr.push(arr);

    expect(redactValue(circular)).toEqual({ ok: true, self: '[Circular]' });
    expect(redactValue(arr)).toEqual(['[Circular]']);
    expect(redactValue(new Error('safe msg'))).toEqual({
      name: 'Error',
      message: 'safe msg',
    });
    expect(redactValue(Symbol('sym'))).toBe('Symbol(sym)');
  });
});
