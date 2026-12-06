import { S3Client } from '@aws-sdk/client-s3';
import { describe, expect, it } from 'vitest';
import {
  buildEmailOtpInitiateAuthInput,
  buildEmailOtpVerifyChallengeInput,
  createCognitoClient,
} from '../../../backend/src/integrations/cognito/client.js';
import {
  ALLOWED_UPLOAD_CONTENT_TYPES,
  MAX_UPLOAD_SIZE_BYTES,
  buildInstitutionObjectKey,
  createPresignedDownloadUrl,
  createPresignedUploadUrl,
  createS3Client,
  validateUploadIntentInput,
} from '../../../backend/src/integrations/s3/client.js';
import { ValidationError } from '../../../backend/src/shared/errors/app-error.js';

describe('Cognito EMAIL_OTP and Private S3 integration foundations', () => {
  it('builds Cognito USER_AUTH EMAIL_OTP payloads without password fallback', () => {
    const client = createCognitoClient('ap-south-1');
    expect(client).toBeDefined();

    const init = buildEmailOtpInitiateAuthInput({
      clientId: 'cognito_client_123',
      email: '  Asha@Campus.EDU ',
    });
    expect(init).toEqual({
      AuthFlow: 'USER_AUTH',
      ClientId: 'cognito_client_123',
      AuthParameters: {
        USERNAME: 'asha@campus.edu',
        PREFERRED_CHALLENGE: 'EMAIL_OTP',
      },
    });

    const verify = buildEmailOtpVerifyChallengeInput({
      clientId: 'cognito_client_123',
      email: 'Asha@Campus.EDU',
      session: 'sess_token_abc',
      otpCode: '123456',
    });
    expect(verify).toEqual({
      ChallengeName: 'EMAIL_OTP',
      ClientId: 'cognito_client_123',
      Session: 'sess_token_abc',
      ChallengeResponses: {
        USERNAME: 'asha@campus.edu',
        EMAIL_OTP_CODE: '123456',
      },
    });
  });

  it('enforces S3 <= 5 MB size limit, PDF/JPG/PNG allowlist, and safe institution prefix keys', () => {
    const s3 = createS3Client('ap-south-1');
    expect(s3).toBeDefined();
    expect(MAX_UPLOAD_SIZE_BYTES).toBe(5 * 1024 * 1024);
    expect(ALLOWED_UPLOAD_CONTENT_TYPES).toEqual([
      'application/pdf',
      'image/jpeg',
      'image/png',
    ]);

    expect(() =>
      validateUploadIntentInput({
        contentType: 'application/pdf',
        sizeBytes: MAX_UPLOAD_SIZE_BYTES,
      }),
    ).not.toThrow();

    expect(() =>
      validateUploadIntentInput({
        contentType: 'application/pdf',
        sizeBytes: MAX_UPLOAD_SIZE_BYTES + 1,
      }),
    ).toThrow(ValidationError);

    expect(() =>
      validateUploadIntentInput({
        contentType: 'application/zip',
        sizeBytes: 1024,
      }),
    ).toThrow(ValidationError);

    expect(
      buildInstitutionObjectKey({
        institutionId: 'inst_mit',
        userId: 'usr_01',
        category: 'resumes',
        documentId: 'doc_1',
        contentType: 'application/pdf',
      }),
    ).toBe('institutions/inst_mit/users/usr_01/resumes/doc_1.pdf');

    expect(() =>
      buildInstitutionObjectKey({
        institutionId: '../other',
        userId: 'usr_01',
        category: 'resumes',
        documentId: 'doc_1',
        contentType: 'image/png',
      }),
    ).toThrow(ValidationError);
  });

  it('generates short-lived pre-signed upload and download URLs for private S3', async () => {
    const s3 = new S3Client({
      region: 'ap-south-1',
      credentials: {
        accessKeyId: 'local-unit-test-only',
        secretAccessKey: 'local-unit-test-only',
      },
    });
    const objectKey = buildInstitutionObjectKey({
      institutionId: 'inst_mit',
      userId: 'usr_01',
      category: 'resumes',
      documentId: 'doc_1',
      contentType: 'application/pdf',
    });

    const uploadUrl = await createPresignedUploadUrl(s3, {
      bucketName: 'campus-placement-docs-dev-123456789012-ap-south-1',
      objectKey,
      contentType: 'application/pdf',
      sizeBytes: 102_400,
    });
    expect(uploadUrl).toContain(
      'campus-placement-docs-dev-123456789012-ap-south-1.s3.ap-south-1.amazonaws.com',
    );
    expect(uploadUrl).toContain('X-Amz-Expires=300');

    const downloadUrl = await createPresignedDownloadUrl(s3, {
      bucketName: 'campus-placement-docs-dev-123456789012-ap-south-1',
      objectKey,
      expiresInSeconds: 120,
    });
    expect(downloadUrl).toContain('X-Amz-Expires=120');
  });
});
