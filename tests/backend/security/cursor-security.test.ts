import { describe, expect, it } from 'vitest';
import {
  decodeSignedCursor,
  encodeSignedCursor,
} from '../../../backend/src/repositories/cursor.js';
import { ValidationError } from '../../../backend/src/shared/errors/app-error.js';

const TEST_SECRET = 'unit-test-hmac-secret-at-least-32-chars';

describe('signed HMAC cursor pagination security', () => {
  it('encodes and decodes a valid Base64URL signed cursor', () => {
    const token = encodeSignedCursor({
      index: 'GSI1',
      partitionKey: 'INST#inst_mit#DRIVES',
      lastEvaluatedKey: {
        PK: 'INST#inst_mit#DRIVE#drv_101',
        SK: 'METADATA',
        GSI1PK: 'INST#inst_mit#DRIVES',
        GSI1SK: 'STATUS#OPEN#DATE#2026-12-20T09:00:00.000Z#DRIVE#drv_101',
      },
      secret: TEST_SECRET,
      nowEpochSeconds: 1_700_000_000,
      ttlSeconds: 900,
    });

    expect(token).toMatch(/^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/);

    const decoded = decodeSignedCursor(token, {
      index: 'GSI1',
      partitionKey: 'INST#inst_mit#DRIVES',
      secret: TEST_SECRET,
      nowEpochSeconds: 1_700_000_100,
    });

    expect(decoded).toEqual({
      PK: 'INST#inst_mit#DRIVE#drv_101',
      SK: 'METADATA',
      GSI1PK: 'INST#inst_mit#DRIVES',
      GSI1SK: 'STATUS#OPEN#DATE#2026-12-20T09:00:00.000Z#DRIVE#drv_101',
    });
  });

  it('rejects tampered payload or tampered signature', () => {
    const token = encodeSignedCursor({
      index: 'GSI1',
      partitionKey: 'INST#inst_mit#DRIVES',
      lastEvaluatedKey: { PK: 'INST#inst_mit#DRIVE#drv_101', SK: 'METADATA' },
      secret: TEST_SECRET,
      nowEpochSeconds: 1_700_000_000,
    });

    const [payloadPart, sigPart] = token.split('.');
    expect(payloadPart).toBeDefined();
    expect(sigPart).toBeDefined();

    const forgedPayload = Buffer.from(
      JSON.stringify({
        v: 1,
        idx: 'GSI1',
        pk: 'INST#inst_other#DRIVES',
        key: { PK: 'INST#inst_other#DRIVE#drv_999', SK: 'METADATA' },
        exp: 1_700_000_900,
      }),
    ).toString('base64url');

    expect(() =>
      decodeSignedCursor(`${forgedPayload}.${sigPart}`, {
        index: 'GSI1',
        partitionKey: 'INST#inst_other#DRIVES',
        secret: TEST_SECRET,
        nowEpochSeconds: 1_700_000_100,
      }),
    ).toThrow(ValidationError);

    const tamperedSig = `${sigPart?.slice(0, -1)}${sigPart?.endsWith('A') ? 'B' : 'A'}`;
    expect(() =>
      decodeSignedCursor(`${payloadPart}.${tamperedSig}`, {
        index: 'GSI1',
        partitionKey: 'INST#inst_mit#DRIVES',
        secret: TEST_SECRET,
        nowEpochSeconds: 1_700_000_100,
      }),
    ).toThrow(ValidationError);
  });

  it('rejects cross-institution replay, wrong index, expired, and malformed cursors', () => {
    const token = encodeSignedCursor({
      index: 'GSI1',
      partitionKey: 'INST#inst_mit#DRIVES',
      lastEvaluatedKey: { PK: 'INST#inst_mit#DRIVE#drv_101', SK: 'METADATA' },
      secret: TEST_SECRET,
      nowEpochSeconds: 1_700_000_000,
      ttlSeconds: 300,
    });

    // Cross-institution replay
    expect(() =>
      decodeSignedCursor(token, {
        index: 'GSI1',
        partitionKey: 'INST#inst_other#DRIVES',
        secret: TEST_SECRET,
        nowEpochSeconds: 1_700_000_100,
      }),
    ).toThrow(ValidationError);

    // Wrong index
    expect(() =>
      decodeSignedCursor(token, {
        index: 'GSI2',
        partitionKey: 'INST#inst_mit#DRIVES',
        secret: TEST_SECRET,
        nowEpochSeconds: 1_700_000_100,
      }),
    ).toThrow(ValidationError);

    // Expired
    expect(() =>
      decodeSignedCursor(token, {
        index: 'GSI1',
        partitionKey: 'INST#inst_mit#DRIVES',
        secret: TEST_SECRET,
        nowEpochSeconds: 1_700_000_301,
      }),
    ).toThrow(ValidationError);

    // Malformed
    for (const bad of ['', 'not-a-cursor', 'a.b.c', 'invalid!.invalid!']) {
      expect(() =>
        decodeSignedCursor(bad, {
          index: 'GSI1',
          partitionKey: 'INST#inst_mit#DRIVES',
          secret: TEST_SECRET,
          nowEpochSeconds: 1_700_000_100,
        }),
      ).toThrow(ValidationError);
    }
  });
});
