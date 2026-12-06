import {
  UpdateCommand,
  type DynamoDBDocumentClient,
} from '@aws-sdk/lib-dynamodb';
import { RateLimitError } from '../shared/errors/app-error.js';
import { rateLimitKeys } from './keys.js';

export async function consumeRateLimit(
  docClient: DynamoDBDocumentClient,
  tableName: string,
  input: {
    scope: string;
    actorKey: string;
    maxRequests: number;
    windowSeconds: number;
    nowEpochSeconds?: number;
  },
): Promise<void> {
  const now = input.nowEpochSeconds ?? Math.floor(Date.now() / 1000);
  const windowBucket = Math.floor(now / input.windowSeconds);
  const expiresAt = (windowBucket + 1) * input.windowSeconds + 60;
  const key = rateLimitKeys(input.scope, input.actorKey, windowBucket);

  const result = await docClient.send(
    new UpdateCommand({
      TableName: tableName,
      Key: key,
      UpdateExpression:
        'SET entityType = :type, expiresAt = :ttl ADD requestCount :one',
      ExpressionAttributeValues: {
        ':type': 'RATE_LIMIT',
        ':ttl': expiresAt,
        ':one': 1,
      },
      ReturnValues: 'UPDATED_NEW',
    }),
  );

  const count = Number(result.Attributes?.requestCount ?? 1);
  if (count > input.maxRequests) {
    throw new RateLimitError(
      `Too many requests for ${input.scope}. Please wait before retrying.`,
    );
  }
}
