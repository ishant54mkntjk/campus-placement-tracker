import {
  ApiGatewayManagementApiClient,
  GoneException,
  PostToConnectionCommand,
} from '@aws-sdk/client-apigatewaymanagementapi';
import type { DynamoDBDocumentClient } from '@aws-sdk/lib-dynamodb';
import type { NotificationEventType } from '../domain/notifications.js';
import {
  deleteWsConnection,
  listUserWsConnections,
} from '../repositories/ws-repository.js';
import type { Logger } from '../shared/logger/logger.js';

export function createWebSocketManagementClient(
  endpoint: string,
): ApiGatewayManagementApiClient {
  const normalizedEndpoint = endpoint.startsWith('https://')
    ? endpoint
    : `https://${endpoint.replace(/^wss?:\/\//, '')}`;
  return new ApiGatewayManagementApiClient({ endpoint: normalizedEndpoint });
}

function isGoneError(err: unknown): boolean {
  if (err instanceof GoneException) return true;
  if (typeof err === 'object' && err !== null) {
    const rec = err as {
      name?: string;
      $metadata?: { httpStatusCode?: number };
    };
    return (
      rec.name === 'GoneException' || rec.$metadata?.httpStatusCode === 410
    );
  }
  return false;
}

export async function deliverRealtimeNotificationHint(input: {
  docClient: DynamoDBDocumentClient;
  tableName: string;
  apigwClient?: ApiGatewayManagementApiClient;
  institutionId: string;
  userIds: string[];
  eventType: NotificationEventType;
  entityKind?: string;
  entityId?: string;
  logger?: Logger;
}): Promise<{ delivered: number; cleanedUp: number }> {
  if (!input.apigwClient) {
    return { delivered: 0, cleanedUp: 0 };
  }

  let delivered = 0;
  let cleanedUp = 0;
  const payload = JSON.stringify({
    type: 'NOTIFICATION_CREATED',
    eventType: input.eventType,
    ...(input.entityKind ? { entityKind: input.entityKind } : {}),
    ...(input.entityId ? { entityId: input.entityId } : {}),
    timestamp: new Date().toISOString(),
  });

  const uniqueUsers = [...new Set(input.userIds)].filter(Boolean);

  for (const userId of uniqueUsers) {
    const connections = await listUserWsConnections(
      input.docClient,
      input.tableName,
      input.institutionId,
      userId,
    );

    for (const conn of connections) {
      try {
        await input.apigwClient.send(
          new PostToConnectionCommand({
            ConnectionId: conn.connectionId,
            Data: Buffer.from(payload, 'utf8'),
          }),
        );
        delivered += 1;
      } catch (err) {
        if (isGoneError(err)) {
          await deleteWsConnection(
            input.docClient,
            input.tableName,
            conn.connectionId,
          );
          cleanedUp += 1;
        } else {
          input.logger?.warn('WebSocket PostToConnection failed', {
            connectionId: conn.connectionId,
            error: err,
          });
        }
      }
    }
  }

  return { delivered, cleanedUp };
}
