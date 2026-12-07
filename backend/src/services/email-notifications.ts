import crypto from 'node:crypto';
import type { SESClient } from '@aws-sdk/client-ses';
import type { DynamoDBDocumentClient } from '@aws-sdk/lib-dynamodb';
import type { NotificationEventType } from '../domain/notifications.js';
import {
  escapeHtml,
  sanitizeEmailSubject,
  sendTransactionalEmail,
} from '../integrations/ses/client.js';
import {
  beginIdempotentOperation,
  completeIdempotentOperation,
} from '../repositories/base-repository.js';
import type { Logger } from '../shared/logger/logger.js';

export interface EmailTemplatePayload {
  eventType: NotificationEventType;
  recipientName: string;
  title: string;
  message: string;
}

export function buildNotificationEmailTemplate(input: EmailTemplatePayload): {
  subject: string;
  textBody: string;
  htmlBody: string;
} {
  const subject = sanitizeEmailSubject(
    `Campus Placement Tracker — ${input.title}`,
  );
  const safeName = escapeHtml(input.recipientName);
  const safeTitle = escapeHtml(input.title);
  const safeMessage = escapeHtml(input.message);

  const textBody = [
    `Hello ${input.recipientName},`,
    '',
    input.title,
    input.message,
    '',
    'Sign in to Campus Placement Tracker to view full details.',
  ].join('\n');

  const htmlBody = [
    '<!DOCTYPE html><html><body style="font-family:Arial,sans-serif;color:#0f172a;">',
    `<p>Hello ${safeName},</p>`,
    `<h2 style="color:#4f46e5;">${safeTitle}</h2>`,
    `<p>${safeMessage}</p>`,
    '<p style="color:#64748b;font-size:12px;">Sign in to Campus Placement Tracker to view full details.</p>',
    '</body></html>',
  ].join('');

  return { subject, textBody, htmlBody };
}

export async function sendIdempotentTransactionalEmail(input: {
  docClient: DynamoDBDocumentClient;
  sesClient?: SESClient;
  tableName: string;
  fromEmail?: string;
  recipientUserId: string;
  recipientEmail: string;
  recipientName: string;
  idempotencyKey: string;
  eventType: NotificationEventType;
  title: string;
  message: string;
  logger?: Logger;
}): Promise<{ sent: boolean; skippedReason?: string }> {
  if (!input.sesClient || !input.fromEmail) {
    return { sent: false, skippedReason: 'SES_NOT_CONFIGURED' };
  }

  try {
    const template = buildNotificationEmailTemplate({
      eventType: input.eventType,
      recipientName: input.recipientName,
      title: input.title,
      message: input.message,
    });
    const requestHash = crypto
      .createHash('sha256')
      .update(
        JSON.stringify({
          to: input.recipientEmail,
          eventType: input.eventType,
          title: input.title,
          message: input.message,
        }),
      )
      .digest('hex');

    const idem = await beginIdempotentOperation(
      input.docClient,
      input.tableName,
      {
        scope: 'SES_EMAIL',
        actorId: input.recipientUserId,
        idempotencyKey: input.idempotencyKey,
        requestHash,
      },
    );

    if (idem.status === 'REPLAY') {
      return { sent: false, skippedReason: 'IDEMPOTENT_REPLAY' };
    }

    const result = await sendTransactionalEmail(input.sesClient, {
      fromEmail: input.fromEmail,
      toEmail: input.recipientEmail,
      subject: template.subject,
      textBody: template.textBody,
      htmlBody: template.htmlBody,
      logger: input.logger,
    });

    if (!result.sent) {
      return { sent: false, skippedReason: result.errorName ?? 'SES_ERROR' };
    }

    await completeIdempotentOperation(input.docClient, input.tableName, {
      scope: 'SES_EMAIL',
      actorId: input.recipientUserId,
      idempotencyKey: input.idempotencyKey,
      responseStatus: 200,
      responseBody: JSON.stringify({ messageId: result.messageId ?? '' }),
    });

    return { sent: true };
  } catch (err) {
    input.logger?.warn('Non-fatal email notification error', { error: err });
    return { sent: false, skippedReason: 'EMAIL_PIPELINE_ERROR' };
  }
}
