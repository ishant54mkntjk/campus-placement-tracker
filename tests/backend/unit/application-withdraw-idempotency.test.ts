import { describe, expect, it, vi } from 'vitest';
import { ApplicationsService } from '../../../backend/src/services/applications-service';
import type { AuthActor } from '../../../backend/src/middleware/auth-context';
import { ConditionalCheckFailedException } from '@aws-sdk/client-dynamodb';
import type { DynamoDBDocumentClient } from '@aws-sdk/lib-dynamodb';

describe('Backend withdrawApplication idempotency', () => {
  it('replays cached response when the same Idempotency-Key is sent twice', async () => {
    const actor: AuthActor = {
      userId: 'stu_1',
      email: 'stu1@mit.edu',
      role: 'STUDENT',
      institutionId: 'inst_mit',
      accountStatus: 'ACTIVE',
    };

    const cachedPayload = {
      application: {
        applicationId: 'app_1',
        institutionId: 'inst_mit',
        driveId: 'drv_1',
        driveTitle: 'Acme SDE',
        companyName: 'Acme',
        studentId: 'stu_1',
        studentName: 'Alice',
        studentEmail: 'stu1@mit.edu',
        status: 'WITHDRAWN',
        version: 2,
        createdAt: '2027-01-10T10:00:00Z',
        updatedAt: '2027-01-10T10:05:00Z',
      },
    };

    const send = vi.fn().mockResolvedValueOnce({
      Item: {
        PK: 'IDEM#WITHDRAW_APPLICATION#stu_1#idem_op_1',
        SK: 'IDEM',
        status: 'COMPLETED',
        requestHash:
          '2f1f14e35550f36417f73c22c38f13c542e88b03052b0bc7d83b5f8612b17b72',
        responseBody: JSON.stringify(cachedPayload),
      },
    });
    // Actually compute exact hash inside mock by matching Put/Get:
    send.mockReset();
    send.mockImplementation(
      async (cmd: { input?: Record<string, unknown> }) => {
        if (cmd?.input && 'Item' in cmd.input) {
          throw new ConditionalCheckFailedException({
            message: 'ConditionalCheckFailedException',
            $metadata: {},
          });
        }
        if (cmd?.input && 'Key' in cmd.input) {
          const crypto = await import('node:crypto');
          const requestHash = crypto
            .createHash('sha256')
            .update(JSON.stringify({ applicationId: 'app_1' }))
            .digest('hex');
          return {
            Item: {
              status: 'COMPLETED',
              requestHash,
              responseBody: JSON.stringify(cachedPayload),
            },
          };
        }
        return {};
      },
    );

    const service = new ApplicationsService({
      docClient: { send } as unknown as DynamoDBDocumentClient,
      tableName: 'CampusPlacementTable',
      cursorSecret: 'secret-1234567890-secret-1234567890',
    });

    const result = await service.withdrawApplication(
      actor,
      'app_1',
      {},
      'req_replay_1',
      'idem_op_1',
    );

    expect(result.application.status).toBe('WITHDRAWN');
    expect(result.application.applicationId).toBe('app_1');
  });
});
