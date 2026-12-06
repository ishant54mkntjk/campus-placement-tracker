import crypto from 'node:crypto';
import { z } from 'zod';
import { ValidationError } from '../shared/errors/app-error.js';

export type CursorIndex = 'BASE' | 'GSI1' | 'GSI2';

const CURSOR_VERSION = 1;
const DEFAULT_CURSOR_TTL_SECONDS = 900;

const cursorPayloadSchema = z.object({
  v: z.literal(CURSOR_VERSION),
  idx: z.enum(['BASE', 'GSI1', 'GSI2']),
  pk: z.string().min(1),
  key: z
    .record(z.string(), z.string())
    .refine((obj) => Object.keys(obj).length > 0, {
      message: 'Cursor key cannot be empty',
    }),
  exp: z.number().int().positive(),
});

function assertValidSecret(secret: string): void {
  if (secret.trim().length < 16) {
    throw new Error('Cursor HMAC secret must be at least 16 characters');
  }
}

function signPayload(encodedPayload: string, secret: string): string {
  return crypto
    .createHmac('sha256', secret)
    .update(encodedPayload)
    .digest('base64url');
}

export function encodeSignedCursor(input: {
  index: CursorIndex;
  partitionKey: string;
  lastEvaluatedKey: Record<string, string>;
  secret: string;
  ttlSeconds?: number;
  nowEpochSeconds?: number;
}): string {
  assertValidSecret(input.secret);

  const now = input.nowEpochSeconds ?? Math.floor(Date.now() / 1000);
  const ttl = input.ttlSeconds ?? DEFAULT_CURSOR_TTL_SECONDS;
  const payload = cursorPayloadSchema.parse({
    v: CURSOR_VERSION,
    idx: input.index,
    pk: input.partitionKey,
    key: input.lastEvaluatedKey,
    exp: now + ttl,
  });

  const encodedPayload = Buffer.from(JSON.stringify(payload), 'utf8').toString(
    'base64url',
  );
  const signature = signPayload(encodedPayload, input.secret);
  return `${encodedPayload}.${signature}`;
}

export function decodeSignedCursor(
  token: string,
  expected: {
    index: CursorIndex;
    partitionKey: string;
    secret: string;
    nowEpochSeconds?: number;
  },
): Record<string, string> {
  assertValidSecret(expected.secret);

  const parts = token.split('.');
  if (parts.length !== 2) {
    throw new ValidationError('Invalid pagination cursor format');
  }

  const [encodedPayload, providedSig] = parts;
  if (!encodedPayload || !providedSig) {
    throw new ValidationError('Invalid pagination cursor format');
  }

  const expectedSig = signPayload(encodedPayload, expected.secret);
  const providedBuf = Buffer.from(providedSig, 'utf8');
  const expectedBuf = Buffer.from(expectedSig, 'utf8');

  if (
    providedBuf.length !== expectedBuf.length ||
    !crypto.timingSafeEqual(providedBuf, expectedBuf)
  ) {
    throw new ValidationError('Invalid pagination cursor signature');
  }

  let rawJson: unknown;
  try {
    const decodedStr = Buffer.from(encodedPayload, 'base64url').toString(
      'utf8',
    );
    rawJson = JSON.parse(decodedStr);
  } catch {
    throw new ValidationError('Malformed pagination cursor payload');
  }

  const parsed = cursorPayloadSchema.safeParse(rawJson);
  if (!parsed.success) {
    throw new ValidationError('Invalid pagination cursor payload');
  }

  const now = expected.nowEpochSeconds ?? Math.floor(Date.now() / 1000);
  if (parsed.data.exp <= now) {
    throw new ValidationError('Pagination cursor has expired');
  }

  if (parsed.data.idx !== expected.index) {
    throw new ValidationError('Pagination cursor index mismatch');
  }

  if (parsed.data.pk !== expected.partitionKey) {
    throw new ValidationError('Pagination cursor partition mismatch');
  }

  return parsed.data.key;
}
