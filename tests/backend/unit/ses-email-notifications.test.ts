import { SESClient, SendEmailCommand } from '@aws-sdk/client-ses';
import {
  DynamoDBDocumentClient,
  GetCommand,
  PutCommand,
  UpdateCommand,
} from '@aws-sdk/lib-dynamodb';
import { mockClient } from 'aws-sdk-client-mock';
import { beforeEach, describe, expect, it } from 'vitest';
import {
  buildNotificationEmailTemplate,
  sendIdempotentTransactionalEmail,
} from '../../../backend/src/services/email-notifications.js';

const ddbMock = mockClient(DynamoDBDocumentClient);
const sesMock = mockClient(SESClient);
const TABLE_NAME = 'CampusPlacementTable-test';

describe('SES transactional email notifications & resilience', () => {
  beforeEach(() => {
    ddbMock.reset();
    sesMock.reset();
  });

  it('escapes HTML and strips CRLF from email subjects to prevent injection', () => {
    const tpl = buildNotificationEmailTemplate({
      eventType: 'OFFER_ISSUED',
      recipientName: '<script>alert(1)</script>',
      title: 'Offer\r\nBcc: evil@attacker.com',
      message: 'Package 18 & Benefits',
    });

    expect(tpl.subject).not.toContain('\r');
    expect(tpl.subject).not.toContain('\n');
    expect(tpl.htmlBody).toContain('&lt;script&gt;alert(1)&lt;/script&gt;');
    expect(tpl.htmlBody).toContain('Package 18 &amp; Benefits');
  });

  it('sends SES email once and skips duplicate sends via idempotency replay', async () => {
    ddbMock.on(PutCommand).resolves({});
    ddbMock.on(UpdateCommand).resolves({});
    sesMock.on(SendEmailCommand).resolves({ MessageId: 'ses-msg-1' });

    const first = await sendIdempotentTransactionalEmail({
      docClient: ddbMock as unknown as DynamoDBDocumentClient,
      sesClient: sesMock as unknown as SESClient,
      tableName: TABLE_NAME,
      fromEmail: 'noreply@campus.edu',
      recipientUserId: 'stu_1',
      recipientEmail: 'asha@campus.edu',
      recipientName: 'Asha',
      idempotencyKey: 'offer-off_1',
      eventType: 'OFFER_ISSUED',
      title: 'Offer Issued',
      message: 'Acme Corp issued an offer.',
    });
    expect(first.sent).toBe(true);
    expect(sesMock.commandCalls(SendEmailCommand)).toHaveLength(1);

    // Simulate idempotency replay by rejecting PutCommand with ConditionalCheckFailedException
    const err = new Error('ConditionalCheckFailed');
    err.name = 'ConditionalCheckFailedException';
    Object.setPrototypeOf(err, Error.prototype);
    // Use real ConditionalCheckFailedException behavior via dynamo client error mock:
    const { ConditionalCheckFailedException } =
      await import('@aws-sdk/client-dynamodb');
    ddbMock.reset();
    ddbMock.on(PutCommand).rejectsOnce(
      new ConditionalCheckFailedException({
        $metadata: {},
        message: 'Exists',
      }),
    );
    const crypto = await import('node:crypto');
    const expectedHash = crypto
      .createHash('sha256')
      .update(
        JSON.stringify({
          to: 'asha@campus.edu',
          eventType: 'OFFER_ISSUED',
          title: 'Offer Issued',
          message: 'Acme Corp issued an offer.',
        }),
      )
      .digest('hex');

    ddbMock.on(GetCommand).resolvesOnce({
      Item: {
        requestHash: expectedHash,
        responseStatus: 200,
      },
    });

    const replay = await sendIdempotentTransactionalEmail({
      docClient: ddbMock as unknown as DynamoDBDocumentClient,
      sesClient: sesMock as unknown as SESClient,
      tableName: TABLE_NAME,
      fromEmail: 'noreply@campus.edu',
      recipientUserId: 'stu_1',
      recipientEmail: 'asha@campus.edu',
      recipientName: 'Asha',
      idempotencyKey: 'offer-off_1',
      eventType: 'OFFER_ISSUED',
      title: 'Offer Issued',
      message: 'Acme Corp issued an offer.',
    });
    expect(replay.sent).toBe(false);
    expect(replay.skippedReason).toBe('IDEMPOTENT_REPLAY');
    expect(sesMock.commandCalls(SendEmailCommand)).toHaveLength(1);
  });

  it('handles SES failures gracefully without throwing and losing in-app flow', async () => {
    ddbMock.on(PutCommand).resolves({});
    sesMock.on(SendEmailCommand).rejects(new Error('MessageRejected: Sandbox'));

    const res = await sendIdempotentTransactionalEmail({
      docClient: ddbMock as unknown as DynamoDBDocumentClient,
      sesClient: sesMock as unknown as SESClient,
      tableName: TABLE_NAME,
      fromEmail: 'noreply@campus.edu',
      recipientUserId: 'stu_1',
      recipientEmail: 'unverified@campus.edu',
      recipientName: 'Asha',
      idempotencyKey: 'fail-safe-1',
      eventType: 'DRIVE_PUBLISHED',
      title: 'Drive Published',
      message: 'New drive available.',
    });

    expect(res.sent).toBe(false);
    expect(res.skippedReason).toBeDefined();
  });
});
