import {
  GetIdentityVerificationAttributesCommand,
  GetSendQuotaCommand,
  SESClient,
  SendEmailCommand,
} from '@aws-sdk/client-ses';
import type { Logger } from '../../shared/logger/logger.js';

export function createSesClient(region: string): SESClient {
  return new SESClient({ region });
}

export function escapeHtml(raw: string): string {
  return raw
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function sanitizeEmailSubject(subject: string): string {
  return subject
    .replace(/[\r\n]+/g, ' ')
    .trim()
    .slice(0, 180);
}

export interface SendEmailResult {
  sent: boolean;
  messageId?: string;
  errorName?: string;
}

export async function sendTransactionalEmail(
  sesClient: SESClient,
  input: {
    fromEmail: string;
    toEmail: string;
    subject: string;
    textBody: string;
    htmlBody: string;
    logger?: Logger;
  },
): Promise<SendEmailResult> {
  const safeSubject = sanitizeEmailSubject(input.subject);

  try {
    const res = await sesClient.send(
      new SendEmailCommand({
        Source: input.fromEmail,
        Destination: {
          ToAddresses: [input.toEmail],
        },
        Message: {
          Subject: { Data: safeSubject, Charset: 'UTF-8' },
          Body: {
            Text: { Data: input.textBody, Charset: 'UTF-8' },
            Html: { Data: input.htmlBody, Charset: 'UTF-8' },
          },
        },
      }),
    );

    return { sent: true, messageId: res.MessageId };
  } catch (err) {
    const errorName = err instanceof Error ? err.name : 'SesSendError';
    input.logger?.warn('SES transactional email failed; in-app preserved', {
      errorName,
      error: err,
    });
    return { sent: false, errorName };
  }
}

let cachedSandboxState: { inSandbox: boolean; expiresAtMs: number } | undefined;

export async function checkSesRecipientDeliveryAllowed(
  sesClient: SESClient,
  recipientEmail: string,
  logger?: Logger,
): Promise<{ allowed: boolean; reason?: string }> {
  try {
    const now = Date.now();
    let inSandbox: boolean;
    if (
      process.env.APP_ENV !== 'test' &&
      cachedSandboxState &&
      cachedSandboxState.expiresAtMs > now
    ) {
      inSandbox = cachedSandboxState.inSandbox;
    } else {
      const quota = await sesClient.send(new GetSendQuotaCommand({}));
      const max24HourSend = quota.Max24HourSend ?? 0;
      inSandbox = max24HourSend > 0 && max24HourSend <= 200;
      if (process.env.APP_ENV !== 'test') {
        cachedSandboxState = { inSandbox, expiresAtMs: now + 60_000 };
      }
    }

    if (!inSandbox) {
      return { allowed: true };
    }

    const attrs = await sesClient.send(
      new GetIdentityVerificationAttributesCommand({
        Identities: [recipientEmail],
      }),
    );
    const status =
      attrs.VerificationAttributes?.[recipientEmail]?.VerificationStatus;
    if (status === 'Success') {
      return { allowed: true };
    }

    return {
      allowed: false,
      reason: 'SES_SANDBOX_RECIPIENT_UNVERIFIED',
    };
  } catch (err) {
    logger?.warn('Unable to inspect SES sandbox status; continuing', {
      errorName: err instanceof Error ? err.name : 'UnknownError',
    });
    return { allowed: true };
  }
}
