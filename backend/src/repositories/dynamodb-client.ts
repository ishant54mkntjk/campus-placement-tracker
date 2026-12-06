import {
  ConditionalCheckFailedException,
  DynamoDBClient,
  TransactionCanceledException,
} from '@aws-sdk/client-dynamodb';
import {
  DynamoDBDocumentClient,
  TransactWriteCommand,
  type TransactWriteCommandInput,
} from '@aws-sdk/lib-dynamodb';
import { ConflictError } from '../shared/errors/app-error.js';

export type TransactItem = NonNullable<
  TransactWriteCommandInput['TransactItems']
>[number];

export function createDynamoDbClients(region: string): {
  rawClient: DynamoDBClient;
  docClient: DynamoDBDocumentClient;
} {
  const rawClient = new DynamoDBClient({ region });
  const docClient = DynamoDBDocumentClient.from(rawClient, {
    marshallOptions: {
      removeUndefinedValues: true,
    },
  });
  return { rawClient, docClient };
}

/**
 * Translates DynamoDB conditional-write and transaction-conflict failures
 * into application-level ConflictError (409).
 */
export function mapDynamoDbError(error: unknown): unknown {
  if (error instanceof ConditionalCheckFailedException) {
    return new ConflictError('Conditional write check failed');
  }

  if (error instanceof TransactionCanceledException) {
    const reasons = error.CancellationReasons ?? [];
    const hasConflict = reasons.some(
      (reason) =>
        reason.Code === 'ConditionalCheckFailed' ||
        reason.Code === 'TransactionConflict',
    );
    if (hasConflict) {
      return new ConflictError(
        'Transaction conflicted with existing or concurrent state',
      );
    }
  }

  return error;
}

export async function executeTransaction(
  docClient: DynamoDBDocumentClient,
  transactItems: TransactItem[],
): Promise<void> {
  try {
    await docClient.send(
      new TransactWriteCommand({
        TransactItems: transactItems,
      }),
    );
  } catch (error) {
    throw mapDynamoDbError(error);
  }
}
