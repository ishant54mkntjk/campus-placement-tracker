import {
  CommitmentPolicy,
  KmsKeyringNode,
  buildClient,
} from '@aws-crypto/client-node';
import {
  GetSecretValueCommand,
  SecretsManagerClient,
} from '@aws-sdk/client-secrets-manager';
import nodemailer, { type Transporter } from 'nodemailer';
import { escapeHtml } from '../ses/client.js';
import type { Logger } from '../../shared/logger/logger.js';

export type SupportedCustomEmailTriggerSource =
  | 'CustomEmailSender_SignUp'
  | 'CustomEmailSender_ResendCode'
  | 'CustomEmailSender_Authentication';

export interface CustomEmailSenderEvent {
  version?: string;
  triggerSource: string;
  region: string;
  userPoolId: string;
  userName?: string;
  request: {
    type?: string;
    code?: string | null;
    userAttributes?: Record<string, string | undefined>;
  };
  response?: Record<string, unknown>;
}

export interface GmailSmtpCredentials {
  user: string;
  appPassword: string;
}

export interface CustomEmailSenderDeps {
  decryptCode: (cipherTextBase64: string) => Promise<string>;
  getCredentials: () => Promise<GmailSmtpCredentials>;
  createTransporter: (credentials: GmailSmtpCredentials) => Transporter;
  logger?: Logger;
}

const { decrypt: encryptionSdkDecrypt } = buildClient(
  CommitmentPolicy.REQUIRE_ENCRYPT_ALLOW_DECRYPT,
);

let cachedSecret:
  | {
      secretArn: string;
      credentials: GmailSmtpCredentials;
    }
  | undefined;

export function resetGmailCredentialsCache(): void {
  cachedSecret = undefined;
}

export function createKmsCodeDecryptor(
  kmsKeyArn: string,
): (cipherTextBase64: string) => Promise<string> {
  if (!kmsKeyArn.trim()) {
    throw new Error('COGNITO_KMS_KEY_ARN is required for code decryption');
  }
  const keyring = new KmsKeyringNode({
    generatorKeyId: kmsKeyArn,
    keyIds: [kmsKeyArn],
  });

  return async (cipherTextBase64: string): Promise<string> => {
    const trimmed = cipherTextBase64.trim();
    if (!trimmed) {
      throw new Error('Encrypted OTP code is empty');
    }
    const cipherBytes = Buffer.from(trimmed, 'base64');
    if (cipherBytes.length === 0) {
      throw new Error('Encrypted OTP code is invalid base64');
    }
    const { plaintext } = await encryptionSdkDecrypt(keyring, cipherBytes);
    const otp = plaintext.toString('utf8').trim();
    if (!otp) {
      throw new Error('Decrypted OTP code is empty');
    }
    return otp;
  };
}

export function parseGmailSecretString(
  secretString: string,
  fallbackSenderEmail?: string,
): GmailSmtpCredentials {
  const trimmed = secretString.trim();
  if (!trimmed) {
    throw new Error('Gmail SMTP secret is empty');
  }

  if (trimmed.startsWith('{')) {
    let parsed: Record<string, unknown>;
    try {
      parsed = JSON.parse(trimmed) as Record<string, unknown>;
    } catch {
      throw new Error('Gmail SMTP secret JSON is malformed');
    }
    const userRaw =
      (typeof parsed.user === 'string' && parsed.user) ||
      (typeof parsed.email === 'string' && parsed.email) ||
      (typeof parsed.username === 'string' && parsed.username) ||
      fallbackSenderEmail ||
      '';
    const passRaw =
      (typeof parsed.appPassword === 'string' && parsed.appPassword) ||
      (typeof parsed.password === 'string' && parsed.password) ||
      (typeof parsed.app_password === 'string' && parsed.app_password) ||
      '';

    const user = userRaw.trim();
    const appPassword = passRaw.replace(/\s+/g, '').trim();
    if (!user || !appPassword) {
      throw new Error(
        'Gmail SMTP secret JSON must include user/email and appPassword',
      );
    }
    return { user, appPassword };
  }

  const sender = fallbackSenderEmail?.trim();
  if (!sender) {
    throw new Error(
      'GMAIL_SENDER_EMAIL is required when secret stores a plain App Password',
    );
  }
  return {
    user: sender,
    appPassword: trimmed.replace(/\s+/g, ''),
  };
}

export async function loadGmailSmtpCredentials(options: {
  region: string;
  secretArn: string;
  fallbackSenderEmail?: string;
  secretsClient?: SecretsManagerClient;
}): Promise<GmailSmtpCredentials> {
  if (
    process.env.APP_ENV !== 'test' &&
    cachedSecret &&
    cachedSecret.secretArn === options.secretArn
  ) {
    return cachedSecret.credentials;
  }

  const client =
    options.secretsClient ??
    new SecretsManagerClient({ region: options.region });
  const response = await client.send(
    new GetSecretValueCommand({ SecretId: options.secretArn }),
  );
  if (!response.SecretString) {
    throw new Error('Gmail SMTP secret does not contain SecretString');
  }

  const credentials = parseGmailSecretString(
    response.SecretString,
    options.fallbackSenderEmail,
  );

  if (process.env.APP_ENV !== 'test') {
    cachedSecret = {
      secretArn: options.secretArn,
      credentials,
    };
  }

  return credentials;
}

export function createGmailSmtpTransporter(
  credentials: GmailSmtpCredentials,
): Transporter {
  return nodemailer.createTransport({
    host: 'smtp.gmail.com',
    port: 587,
    secure: false,
    requireTLS: true,
    auth: {
      user: credentials.user,
      pass: credentials.appPassword,
    },
    connectionTimeout: 3000,
    greetingTimeout: 3000,
    socketTimeout: 4000,
  });
}

export function buildOtpEmailContent(input: {
  triggerSource: SupportedCustomEmailTriggerSource;
  otpCode: string;
  recipientName?: string;
}): { subject: string; text: string; html: string } {
  const greetingName = input.recipientName?.trim()
    ? escapeHtml(input.recipientName.trim())
    : 'there';
  const safeOtp = escapeHtml(input.otpCode);

  const templateMap: Record<
    SupportedCustomEmailTriggerSource,
    {
      subject: string;
      heading: string;
      purpose: string;
      validityText: string;
    }
  > = {
    CustomEmailSender_SignUp: {
      subject: 'Campus Placement Tracker — Verify Your Email Address',
      heading: 'Verify your Campus Placement Tracker account',
      purpose:
        'Use the verification code below to confirm your email address and activate your account.',
      validityText: 'This verification code expires in 24 hours.',
    },
    CustomEmailSender_ResendCode: {
      subject: 'Campus Placement Tracker — New Email Verification Code',
      heading: 'Your new verification code',
      purpose:
        'You requested a new verification code to confirm your Campus Placement Tracker email address.',
      validityText: 'This verification code expires in 24 hours.',
    },
    CustomEmailSender_Authentication: {
      subject: 'Campus Placement Tracker — Your Sign-In OTP',
      heading: 'Your passwordless sign-in code',
      purpose:
        'Use this one-time code to sign in to your Campus Placement Tracker account.',
      validityText: 'This sign-in code expires in 3 minutes.',
    },
  };

  const meta = templateMap[input.triggerSource];
  const text = [
    `Hello ${input.recipientName?.trim() || 'there'},`,
    '',
    meta.purpose,
    '',
    `One-Time Code: ${input.otpCode}`,
    '',
    meta.validityText,
    '',
    'Security Notice: Never share this code with anyone, including placement coordinators or support staff. If you did not request this code, you can safely ignore this email.',
    '',
    'Campus Placement Tracker',
  ].join('\n');

  const html = `
<!DOCTYPE html>
<html lang="en">
  <body style="margin:0;padding:24px;background-color:#f8fafc;font-family:Arial,Helvetica,sans-serif;color:#0f172a;">
    <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:560px;margin:0 auto;background:#ffffff;border:1px solid #e2e8f0;border-radius:12px;overflow:hidden;">
      <tr>
        <td style="padding:20px 24px;background:#1e293b;color:#ffffff;">
          <div style="font-size:12px;letter-spacing:0.08em;text-transform:uppercase;color:#94a3b8;">Campus Placement Tracker</div>
          <h1 style="margin:6px 0 0;font-size:20px;line-height:1.3;font-weight:700;">${escapeHtml(meta.heading)}</h1>
        </td>
      </tr>
      <tr>
        <td style="padding:24px;">
          <p style="margin:0 0 12px;font-size:15px;line-height:1.5;">Hello ${greetingName},</p>
          <p style="margin:0 0 20px;font-size:15px;line-height:1.5;color:#334155;">${escapeHtml(meta.purpose)}</p>
          <div style="margin:0 0 20px;padding:16px;background:#f1f5f9;border:1px solid #cbd5e1;border-radius:8px;text-align:center;">
            <div style="font-size:12px;text-transform:uppercase;letter-spacing:0.08em;color:#475569;margin-bottom:6px;">One-Time Verification Code</div>
            <div style="font-size:28px;font-weight:700;letter-spacing:6px;color:#0f172a;font-family:'Courier New',monospace;">${safeOtp}</div>
          </div>
          <p style="margin:0 0 16px;font-size:14px;line-height:1.5;color:#334155;"><strong>${escapeHtml(meta.validityText)}</strong></p>
          <div style="padding:12px 14px;background:#fff7ed;border-left:4px solid #ea580c;border-radius:4px;font-size:13px;line-height:1.5;color:#7c2d12;">
            <strong>Security Warning:</strong> Never share this code with anyone, including placement officers or support staff. If you did not request this email, you can safely ignore it.
          </div>
        </td>
      </tr>
      <tr>
        <td style="padding:14px 24px;background:#f8fafc;border-top:1px solid #e2e8f0;font-size:12px;color:#64748b;">
          Sent by Campus Placement Tracker automated authentication service.
        </td>
      </tr>
    </table>
  </body>
</html>`.trim();

  return { subject: meta.subject, text, html };
}

function classifySmtpError(err: unknown): {
  category:
    | 'SMTP_AUTH_FAILED'
    | 'SMTP_RATE_LIMITED'
    | 'SMTP_TIMEOUT'
    | 'SMTP_DELIVERY_FAILED';
  code?: string;
  responseCode?: number;
} {
  const errObj = err as {
    code?: string;
    responseCode?: number;
    message?: string;
  };
  const code = typeof errObj?.code === 'string' ? errObj.code : undefined;
  const responseCode =
    typeof errObj?.responseCode === 'number' ? errObj.responseCode : undefined;
  const msg = typeof errObj?.message === 'string' ? errObj.message : '';

  if (code === 'EAUTH' || responseCode === 535) {
    return { category: 'SMTP_AUTH_FAILED', code, responseCode };
  }
  if (
    code === 'ETIMEDOUT' ||
    code === 'ESOCKET' ||
    /timeout|timed out/i.test(msg)
  ) {
    return { category: 'SMTP_TIMEOUT', code, responseCode };
  }
  if (
    responseCode === 421 ||
    responseCode === 454 ||
    /rate|limit|quota|too many/i.test(msg)
  ) {
    return { category: 'SMTP_RATE_LIMITED', code, responseCode };
  }
  return { category: 'SMTP_DELIVERY_FAILED', code, responseCode };
}

const SUPPORTED_TRIGGERS = new Set<SupportedCustomEmailTriggerSource>([
  'CustomEmailSender_SignUp',
  'CustomEmailSender_ResendCode',
  'CustomEmailSender_Authentication',
]);

export async function processCustomEmailSenderEvent(
  event: CustomEmailSenderEvent,
  deps: CustomEmailSenderDeps,
): Promise<CustomEmailSenderEvent> {
  if (
    !SUPPORTED_TRIGGERS.has(
      event.triggerSource as SupportedCustomEmailTriggerSource,
    )
  ) {
    deps.logger?.warn('Ignoring unsupported CustomEmailSender trigger', {
      triggerSource: event.triggerSource,
    });
    return event;
  }

  const recipientEmail = event.request?.userAttributes?.email?.trim();
  if (!recipientEmail) {
    throw new Error('CustomEmailSender event is missing recipient email');
  }

  const encryptedCode = event.request?.code;
  if (!encryptedCode) {
    throw new Error('CustomEmailSender event is missing encrypted code');
  }

  const otpCode = await deps.decryptCode(encryptedCode);
  const credentials = await deps.getCredentials();
  const transporter = deps.createTransporter(credentials);

  const emailContent = buildOtpEmailContent({
    triggerSource: event.triggerSource as SupportedCustomEmailTriggerSource,
    otpCode,
    recipientName: event.request?.userAttributes?.name,
  });

  try {
    const info = await transporter.sendMail({
      from: `Campus Placement Tracker <${credentials.user}>`,
      to: recipientEmail,
      subject: emailContent.subject,
      text: emailContent.text,
      html: emailContent.html,
    });

    const accepted = Array.isArray(info?.accepted) ? info.accepted : [];
    const rejected = Array.isArray(info?.rejected) ? info.rejected : [];
    if (rejected.length > 0 || accepted.length === 0) {
      throw new Error('SMTP server did not accept recipient email');
    }

    deps.logger?.info('CustomEmailSender OTP email accepted by SMTP', {
      triggerSource: event.triggerSource,
      messageId: info?.messageId,
    });

    return event;
  } catch (err) {
    const classified = classifySmtpError(err);
    deps.logger?.error('CustomEmailSender SMTP delivery failed', {
      triggerSource: event.triggerSource,
      category: classified.category,
      smtpCode: classified.code,
      responseCode: classified.responseCode,
    });
    throw new Error(`Email delivery failed (${classified.category})`, {
      cause: err,
    });
  }
}
