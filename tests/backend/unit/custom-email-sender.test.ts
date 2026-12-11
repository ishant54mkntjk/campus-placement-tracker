import {
  CommitmentPolicy,
  RawAesKeyringNode,
  RawAesWrappingSuiteIdentifier,
  buildClient,
} from '@aws-crypto/client-node';
import {
  GetSecretValueCommand,
  SecretsManagerClient,
} from '@aws-sdk/client-secrets-manager';
import { mockClient } from 'aws-sdk-client-mock';
import type { Transporter } from 'nodemailer';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { handler as customEmailSenderHandler } from '../../../backend/src/functions/custom-email-sender/handler.js';
import {
  buildOtpEmailContent,
  createKmsCodeDecryptor,
  loadGmailSmtpCredentials,
  parseGmailSecretString,
  processCustomEmailSenderEvent,
  resetGmailCredentialsCache,
  type CustomEmailSenderEvent,
} from '../../../backend/src/integrations/email/custom-email-sender.js';
import {
  createLogger,
  type Logger,
} from '../../../backend/src/shared/logger/logger.js';

const secretsMock = mockClient(SecretsManagerClient);

function makeLoggerSpy(): {
  logger: Logger;
  calls: Array<{
    level: string;
    message: string;
    meta?: Record<string, unknown>;
  }>;
} {
  const calls: Array<{
    level: string;
    message: string;
    meta?: Record<string, unknown>;
  }> = [];
  const record =
    (level: string) => (message: string, meta?: Record<string, unknown>) => {
      calls.push({ level, message, meta });
    };
  return {
    calls,
    logger: {
      debug: record('debug'),
      info: record('info'),
      warn: record('warn'),
      error: record('error'),
    },
  };
}

function makeEvent(
  triggerSource: string,
  overrides?: Partial<CustomEmailSenderEvent['request']>,
): CustomEmailSenderEvent {
  return {
    version: '1',
    triggerSource,
    region: 'ap-south-1',
    userPoolId: 'ap-south-1_ECmaqQbYx',
    userName: 'user-123',
    request: {
      type: 'customEmailSenderRequestV1',
      code: 'ZW5jcnlwdGVkLWNvZGU=',
      userAttributes: {
        email: 'student.new@college.edu',
        name: 'Aarav Sharma',
      },
      ...overrides,
    },
  };
}

describe('CustomEmailSender Gmail SMTP integration', () => {
  beforeEach(() => {
    secretsMock.reset();
    resetGmailCredentialsCache();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('decrypts AWS Encryption SDK ciphertext and validates KmsKeyringNode guardrails', async () => {
    // Round-trip verification using @aws-crypto/client-node CommitmentPolicy.REQUIRE_ENCRYPT_ALLOW_DECRYPT
    const unencryptedMasterKey = new Uint8Array(32).fill(7);
    const keyring = new RawAesKeyringNode({
      keyName: 'test-key',
      keyNamespace: 'cognito-test',
      unencryptedMasterKey,
      wrappingSuite:
        RawAesWrappingSuiteIdentifier.AES256_GCM_IV12_TAG16_NO_PADDING,
    });
    const { encrypt, decrypt } = buildClient(
      CommitmentPolicy.REQUIRE_ENCRYPT_ALLOW_DECRYPT,
    );
    const { result: cipherBytes } = await encrypt(
      keyring,
      Buffer.from('482910', 'utf8'),
    );
    const base64Cipher = Buffer.from(cipherBytes).toString('base64');
    const { plaintext } = await decrypt(
      keyring,
      Buffer.from(base64Cipher, 'base64'),
    );
    expect(plaintext.toString('utf8')).toBe('482910');

    expect(() => createKmsCodeDecryptor('')).toThrow(/COGNITO_KMS_KEY_ARN/);

    const kmsDecryptor = createKmsCodeDecryptor(
      'arn:aws:kms:ap-south-1:754767887425:key/11111111-2222-3333-4444-555555555555',
    );
    await expect(kmsDecryptor('')).rejects.toThrow(/empty/i);
    await expect(
      kmsDecryptor('not-valid-encryption-sdk-bytes'),
    ).rejects.toThrow();
  });

  it('delivers Signup, Resend, and Login EMAIL_OTP emails with accurate expiration and zero leakage', async () => {
    const secretOtp = '739104';
    const secretAppPass = 'abcd efgh ijkl mnop';
    const sendMail = vi.fn<
      (mailOptions: {
        from: string;
        to: string;
        subject: string;
        text: string;
        html: string;
      }) => Promise<{
        messageId: string;
        accepted: string[];
        rejected: string[];
      }>
    >(async () => ({
      messageId: '<msg-1@smtp.gmail.com>',
      accepted: ['student.new@college.edu'],
      rejected: [],
    }));
    const createTransporter = vi.fn(
      () => ({ sendMail }) as unknown as Transporter,
    );
    const { logger, calls } = makeLoggerSpy();

    for (const [triggerSource, expectedValidity] of [
      ['CustomEmailSender_SignUp', '24 hours'],
      ['CustomEmailSender_ResendCode', '24 hours'],
      ['CustomEmailSender_Authentication', '3 minutes'],
    ] as const) {
      await processCustomEmailSenderEvent(makeEvent(triggerSource), {
        decryptCode: async () => secretOtp,
        getCredentials: async () => ({
          user: 'ishant3010y@gmail.com',
          appPassword: secretAppPass.replace(/\s+/g, ''),
        }),
        createTransporter,
        logger,
      });

      const lastCall = sendMail.mock.calls.at(-1)?.[0];
      expect(lastCall).toBeDefined();
      if (!lastCall) throw new Error('Expected sendMail call');
      expect(lastCall.from).toContain('ishant3010y@gmail.com');
      expect(lastCall.to).toBe('student.new@college.edu');
      expect(lastCall.text).toContain(secretOtp);
      expect(lastCall.text).toContain(expectedValidity);
      expect(lastCall.text).toContain('Never share this code');
      expect(lastCall.html).toContain('Campus Placement Tracker');
      expect(lastCall.html).toContain(secretOtp);
      expect(lastCall.html).toContain(expectedValidity);
    }

    const serializedLogs = JSON.stringify(calls);
    expect(serializedLogs).not.toContain(secretOtp);
    expect(serializedLogs).not.toContain('abcdefghijklmnop');
    expect(serializedLogs).not.toContain(secretAppPass);
  });

  it('rejects invalid encrypted payloads without sending email', async () => {
    const sendMail = vi.fn();
    await expect(
      processCustomEmailSenderEvent(makeEvent('CustomEmailSender_SignUp'), {
        decryptCode: async () => {
          throw new Error('InvalidCiphertextException');
        },
        getCredentials: async () => ({
          user: 'ishant3010y@gmail.com',
          appPassword: 'abcdefghijklmnop',
        }),
        createTransporter: () => ({ sendMail }) as unknown as Transporter,
      }),
    ).rejects.toThrow('InvalidCiphertextException');
    expect(sendMail).not.toHaveBeenCalled();

    await expect(
      processCustomEmailSenderEvent(
        makeEvent('CustomEmailSender_SignUp', { code: null }),
        {
          decryptCode: async () => '123456',
          getCredentials: async () => ({
            user: 'ishant3010y@gmail.com',
            appPassword: 'abcdefghijklmnop',
          }),
          createTransporter: () => ({ sendMail }) as unknown as Transporter,
        },
      ),
    ).rejects.toThrow(/missing encrypted code/i);
  });

  it('handles SMTP auth failure, timeout, and Gmail rate limiting without leaking secrets', async () => {
    const secretOtp = '991122';
    const secretPass = 'supersecretapppass';
    const { logger, calls } = makeLoggerSpy();

    const errorCases: Array<{
      err: Error & { code?: string; responseCode?: number };
      expectedCategory: string;
    }> = [
      {
        err: Object.assign(
          new Error(
            'Invalid login: 535-5.7.8 Username and Password not accepted',
          ),
          {
            code: 'EAUTH',
            responseCode: 535,
          },
        ),
        expectedCategory: 'SMTP_AUTH_FAILED',
      },
      {
        err: Object.assign(new Error('Connection timeout'), {
          code: 'ETIMEDOUT',
        }),
        expectedCategory: 'SMTP_TIMEOUT',
      },
      {
        err: Object.assign(
          new Error('454 4.7.0 Too many login attempts / daily quota exceeded'),
          {
            responseCode: 454,
          },
        ),
        expectedCategory: 'SMTP_RATE_LIMITED',
      },
    ];

    for (const testCase of errorCases) {
      const sendMail = vi.fn(async () => {
        throw testCase.err;
      });

      await expect(
        processCustomEmailSenderEvent(
          makeEvent('CustomEmailSender_Authentication'),
          {
            decryptCode: async () => secretOtp,
            getCredentials: async () => ({
              user: 'ishant3010y@gmail.com',
              appPassword: secretPass,
            }),
            createTransporter: () => ({ sendMail }) as unknown as Transporter,
            logger,
          },
        ),
      ).rejects.toThrow(testCase.expectedCategory);
    }

    const serializedLogs = JSON.stringify(calls);
    expect(serializedLogs).not.toContain(secretOtp);
    expect(serializedLogs).not.toContain(secretPass);
  });

  it('handles Secrets Manager errors and missing/malformed credentials cleanly', async () => {
    secretsMock
      .on(GetSecretValueCommand)
      .rejects(new Error('AccessDeniedException'));

    await expect(
      loadGmailSmtpCredentials({
        region: 'ap-south-1',
        secretArn:
          'arn:aws:secretsmanager:ap-south-1:754767887425:secret:gmail-test',
        secretsClient: secretsMock as unknown as SecretsManagerClient,
      }),
    ).rejects.toThrow('AccessDeniedException');

    secretsMock.on(GetSecretValueCommand).resolves({ SecretString: undefined });
    await expect(
      loadGmailSmtpCredentials({
        region: 'ap-south-1',
        secretArn:
          'arn:aws:secretsmanager:ap-south-1:754767887425:secret:gmail-test',
        secretsClient: secretsMock as unknown as SecretsManagerClient,
      }),
    ).rejects.toThrow(/SecretString/i);

    expect(() => parseGmailSecretString('{}')).toThrow(
      /must include user\/email/i,
    );
    expect(() => parseGmailSecretString('plainpassonly')).toThrow(
      /GMAIL_SENDER_EMAIL is required/,
    );
    expect(
      parseGmailSecretString('abcd efgh ijkl mnop', 'ishant3010y@gmail.com'),
    ).toEqual({
      user: 'ishant3010y@gmail.com',
      appPassword: 'abcdefghijklmnop',
    });
  });

  it('fails fast in Lambda handler when required KMS or Secrets Manager env vars are missing', async () => {
    const prevKms = process.env.COGNITO_KMS_KEY_ARN;
    const prevSecret = process.env.GMAIL_SMTP_SECRET_ARN;
    delete process.env.COGNITO_KMS_KEY_ARN;
    delete process.env.GMAIL_SMTP_SECRET_ARN;

    try {
      await expect(
        customEmailSenderHandler(makeEvent('CustomEmailSender_SignUp')),
      ).rejects.toThrow(/COGNITO_KMS_KEY_ARN|GMAIL_SMTP_SECRET_ARN/);
    } finally {
      if (prevKms !== undefined) process.env.COGNITO_KMS_KEY_ARN = prevKms;
      if (prevSecret !== undefined)
        process.env.GMAIL_SMTP_SECRET_ARN = prevSecret;
    }
  });

  it('escapes HTML in recipient name and verifies logger redaction safety', () => {
    const email = buildOtpEmailContent({
      triggerSource: 'CustomEmailSender_SignUp',
      otpCode: '123456',
      recipientName: '<script>alert(1)</script>',
    });
    expect(email.html).not.toContain('<script>');
    expect(email.html).toContain('&lt;script&gt;alert(1)&lt;/script&gt;');

    const realLogger = createLogger('info');
    const consoleSpy = vi.spyOn(console, 'log').mockImplementation(() => {});
    realLogger.info('test redaction', {
      otp: '123456',
      appPassword: 'secret-value',
    });
    expect(consoleSpy).toHaveBeenCalledTimes(1);
    const logged = String(consoleSpy.mock.calls[0]?.[0] ?? '');
    expect(logged).not.toContain('123456');
    expect(logged).not.toContain('secret-value');
  });
});
