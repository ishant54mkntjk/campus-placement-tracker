import {
  createGmailSmtpTransporter,
  createKmsCodeDecryptor,
  loadGmailSmtpCredentials,
  processCustomEmailSenderEvent,
  type CustomEmailSenderEvent,
} from '../../integrations/email/custom-email-sender.js';
import { parseBackendEnv } from '../../shared/config/env.js';
import { createLogger } from '../../shared/logger/logger.js';

let cachedDecryptor:
  ((cipherTextBase64: string) => Promise<string>) | undefined;

export async function handler(
  event: CustomEmailSenderEvent,
): Promise<CustomEmailSenderEvent> {
  const env = parseBackendEnv();
  const logger = createLogger(env.LOG_LEVEL);

  const kmsKeyArn = env.COGNITO_KMS_KEY_ARN;
  const secretArn = env.GMAIL_SMTP_SECRET_ARN;
  if (!kmsKeyArn || !secretArn) {
    throw new Error(
      'Missing required COGNITO_KMS_KEY_ARN or GMAIL_SMTP_SECRET_ARN',
    );
  }

  if (!cachedDecryptor || process.env.APP_ENV === 'test') {
    cachedDecryptor = createKmsCodeDecryptor(kmsKeyArn);
  }

  return processCustomEmailSenderEvent(event, {
    decryptCode: cachedDecryptor,
    getCredentials: () =>
      loadGmailSmtpCredentials({
        region: env.AWS_REGION,
        secretArn,
        fallbackSenderEmail: env.GMAIL_SENDER_EMAIL,
      }),
    createTransporter: createGmailSmtpTransporter,
    logger,
  });
}
