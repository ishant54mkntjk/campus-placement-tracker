import {
  ApiGatewayManagementApiClient,
  GoneException,
  PostToConnectionCommand,
} from '@aws-sdk/client-apigatewaymanagementapi';
import {
  DeleteCommand,
  DynamoDBDocumentClient,
  GetCommand,
  PutCommand,
  QueryCommand,
} from '@aws-sdk/lib-dynamodb';
import { mockClient } from 'aws-sdk-client-mock';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  handler,
  type WebSocketEventWithExtras,
} from '../../../backend/src/functions/realtime/handler.js';
import { deliverRealtimeNotificationHint } from '../../../backend/src/services/realtime-service.js';

const ddbMock = mockClient(DynamoDBDocumentClient);
const apigwMock = mockClient(ApiGatewayManagementApiClient);

function makeWsEvent(
  routeKey: '$connect' | '$disconnect' | '$default',
  connectionId: string,
  extras?: {
    headers?: Record<string, string>;
    queryStringParameters?: Record<string, string>;
    body?: string;
  },
): WebSocketEventWithExtras {
  return {
    requestContext: {
      routeKey,
      eventType:
        routeKey === '$connect'
          ? 'CONNECT'
          : routeKey === '$disconnect'
            ? 'DISCONNECT'
            : 'MESSAGE',
      extendedRequestId: 'ext-1',
      requestTime: '01/Jan/2027:00:00:00 +0000',
      messageDirection: 'IN',
      messageId: 'msg-1',
      stage: 'dev',
      connectedAt: 1798761600000,
      requestTimeEpoch: 1798761600000,
      requestId: 'ws-req-1',
      domainName: 'ws.example.com',
      connectionId,
      apiId: 'ws-api-1',
    },
    isBase64Encoded: false,
    headers: extras?.headers,
    queryStringParameters: extras?.queryStringParameters,
    body: extras?.body,
  };
}

describe('WebSocket real-time infrastructure & delivery', () => {
  const prevEnv = { ...process.env };

  beforeEach(() => {
    ddbMock.reset();
    apigwMock.reset();
    process.env.DYNAMODB_TABLE_NAME = 'CampusPlacementTable-test';
    process.env.COGNITO_USER_POOL_ID = 'ap-south-1_TestPool';
    process.env.COGNITO_CLIENT_ID = 'client-test';
  });

  afterEach(() => {
    process.env = { ...prevEnv };
  });

  it('authenticates $connect with Cognito JWT, saves connection, and cleans up on $disconnect', async () => {
    ddbMock.on(GetCommand).resolvesOnce({
      Item: {
        userId: 'stu_1',
        institutionId: 'inst_mit',
        email: 'stu1@mit.edu',
        role: 'STUDENT',
        accountStatus: 'ACTIVE',
        emailVerified: true,
      },
    });
    ddbMock.on(PutCommand).resolves({});
    ddbMock.on(DeleteCommand).resolves({});

    const connectRes = await handler(
      makeWsEvent('$connect', 'conn_1', {
        queryStringParameters: { token: 'valid-jwt' },
      }),
      undefined,
      {
        tokenVerifier: {
          async verifyAccessToken() {
            return { sub: 'stu_1', clientId: 'client-test', exp: 9999999999 };
          },
        },
      },
    );
    expect((connectRes as { statusCode: number }).statusCode).toBe(200);
    expect(ddbMock.commandCalls(PutCommand)).toHaveLength(1);

    const disconnectRes = await handler(makeWsEvent('$disconnect', 'conn_1'));
    expect((disconnectRes as { statusCode: number }).statusCode).toBe(200);
    expect(ddbMock.commandCalls(DeleteCommand)).toHaveLength(1);
  });

  it('rejects unauthenticated $connect (401) and cleans up GoneException connections on delivery', async () => {
    const unauthRes = await handler(makeWsEvent('$connect', 'conn_bad'));
    expect((unauthRes as { statusCode: number }).statusCode).toBe(401);

    ddbMock.on(QueryCommand).resolvesOnce({
      Items: [
        { connectionId: 'conn_active', userId: 'stu_1' },
        { connectionId: 'conn_stale', userId: 'stu_1' },
      ],
    });
    ddbMock.on(DeleteCommand).resolves({});

    apigwMock
      .on(PostToConnectionCommand)
      .resolvesOnce({})
      .rejectsOnce(
        new GoneException({
          $metadata: { httpStatusCode: 410 },
          message: 'Gone',
        }),
      );

    const delivery = await deliverRealtimeNotificationHint({
      docClient: ddbMock as unknown as DynamoDBDocumentClient,
      tableName: 'CampusPlacementTable-test',
      apigwClient: apigwMock as unknown as ApiGatewayManagementApiClient,
      institutionId: 'inst_mit',
      userIds: ['stu_1'],
      eventType: 'OFFER_ISSUED',
      entityKind: 'OFFER',
      entityId: 'off_1',
    });

    expect(delivery.delivered).toBe(1);
    expect(delivery.cleanedUp).toBe(1);
    expect(ddbMock.commandCalls(DeleteCommand)).toHaveLength(1);
  });
});
