import {
  CodeMismatchException,
  CognitoIdentityProviderClient,
  ConfirmSignUpCommand,
  ExpiredCodeException,
  GlobalSignOutCommand,
  InitiateAuthCommand,
  InvalidParameterException,
  NotAuthorizedException,
  ResendConfirmationCodeCommand,
  RespondToAuthChallengeCommand,
  RevokeTokenCommand,
  SignUpCommand,
} from '@aws-sdk/client-cognito-identity-provider';
import {
  GetIdentityVerificationAttributesCommand,
  GetSendQuotaCommand,
  SESClient,
} from '@aws-sdk/client-ses';
import {
  DynamoDBDocumentClient,
  GetCommand,
  PutCommand,
  TransactWriteCommand,
  UpdateCommand,
} from '@aws-sdk/lib-dynamodb';
import { mockClient } from 'aws-sdk-client-mock';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { CognitoTokenVerifier } from '../../../backend/src/middleware/jwt-verifier.js';
import { AuthService } from '../../../backend/src/services/auth-service.js';
import {
  ConflictError,
  ForbiddenError,
  RateLimitError,
  UnauthorizedError,
  ValidationError,
} from '../../../backend/src/shared/errors/app-error.js';

const ddbMock = mockClient(DynamoDBDocumentClient);
const cognitoMock = mockClient(CognitoIdentityProviderClient);
const sesMock = mockClient(SESClient);

const TABLE_NAME = 'CampusPlacementTable-test';
const CLIENT_ID = 'cognito_client_test';

function makeVerifier(sub = 'sub_student_1'): CognitoTokenVerifier {
  return {
    verifyAccessToken: vi.fn(async (token: string) => {
      if (token === 'valid-access-token') {
        return {
          sub,
          clientId: CLIENT_ID,
          exp: Math.floor(Date.now() / 1000) + 3600,
        };
      }
      throw new Error('Invalid token');
    }),
  };
}

describe('AuthService Phase 3 flows (mocked Cognito + DynamoDB)', () => {
  beforeEach(() => {
    ddbMock.reset();
    cognitoMock.reset();
  });

  it('registers a STUDENT passwordlessly and rejects TPO_ADMIN self-assignment', async () => {
    // Rate limit update -> count 1
    ddbMock.on(UpdateCommand).resolves({ Attributes: { requestCount: 1 } });
    // Email lock check -> does not exist
    ddbMock.on(GetCommand).resolves({ Item: undefined });
    // Cognito SignUp succeeds with sub
    cognitoMock.on(SignUpCommand).resolves({ UserSub: 'sub_student_1' });
    // DynamoDB TransactWrite (EMAIL_LOCK + USER + AUDIT)
    ddbMock.on(TransactWriteCommand).resolves({});

    const service = new AuthService({
      cognitoClient: cognitoMock as unknown as CognitoIdentityProviderClient,
      docClient: ddbMock as unknown as DynamoDBDocumentClient,
      tableName: TABLE_NAME,
      clientId: CLIENT_ID,
      tokenVerifier: makeVerifier(),
    });

    const result = await service.register(
      {
        email: '  Asha@Campus.EDU ',
        fullName: 'Asha Sharma',
        role: 'STUDENT',
        institutionId: 'inst_default',
        enrollmentNumber: '2026CS01',
      },
      'req-reg-1',
    );

    expect(result).toMatchObject({
      userId: 'sub_student_1',
      email: 'asha@campus.edu',
      role: 'STUDENT',
      accountStatus: 'ACTIVE',
      emailVerified: false,
    });

    // Verify passwordless SignUp (no Password sent)
    const signUpCalls = cognitoMock.commandCalls(SignUpCommand);
    expect(signUpCalls).toHaveLength(1);
    expect(signUpCalls[0]?.args[0].input.Password).toBeUndefined();

    // Verify TPO_ADMIN cannot self-register
    await expect(
      service.register(
        {
          email: 'hacker@campus.edu',
          fullName: 'Evil Admin',
          role: 'TPO_ADMIN' as 'STUDENT',
        },
        'req-reg-2',
      ),
    ).rejects.toBeInstanceOf(ValidationError);
  });

  it('registers RECRUITER with PENDING_APPROVAL and blocks duplicate email with 409', async () => {
    ddbMock.on(UpdateCommand).resolves({ Attributes: { requestCount: 1 } });
    ddbMock
      .on(GetCommand, { Key: { PK: 'EMAIL#hr@acme.com', SK: 'LOCK' } })
      .resolvesOnce({ Item: undefined })
      .resolvesOnce({
        Item: { PK: 'EMAIL#hr@acme.com', SK: 'LOCK', userId: 'sub_rec_1' },
      });
    cognitoMock.on(SignUpCommand).resolves({ UserSub: 'sub_rec_1' });
    ddbMock.on(TransactWriteCommand).resolves({});

    const service = new AuthService({
      cognitoClient: cognitoMock as unknown as CognitoIdentityProviderClient,
      docClient: ddbMock as unknown as DynamoDBDocumentClient,
      tableName: TABLE_NAME,
      clientId: CLIENT_ID,
      tokenVerifier: makeVerifier(),
    });

    const rec = await service.register(
      {
        email: 'hr@acme.com',
        fullName: 'Priya HR',
        role: 'RECRUITER',
        companyName: 'Acme Cloud',
      },
      'req-rec-1',
    );
    expect(rec.accountStatus).toBe('PENDING_APPROVAL');

    // Duplicate email lock already exists -> ConflictError 409
    await expect(
      service.register(
        {
          email: 'hr@acme.com',
          fullName: 'Priya HR',
          role: 'RECRUITER',
        },
        'req-rec-dup',
      ),
    ).rejects.toBeInstanceOf(ConflictError);
  });

  it('confirms signup OTP, resends confirmation, and handles wrong/expired OTP', async () => {
    ddbMock.on(UpdateCommand).resolves({ Attributes: { requestCount: 1 } });
    cognitoMock.on(ConfirmSignUpCommand).resolves({});
    ddbMock
      .on(GetCommand, {
        Key: { PK: 'EMAIL#asha@campus.edu', SK: 'LOCK' },
      })
      .resolves({ Item: { userId: 'sub_student_1' } })
      .on(GetCommand, {
        Key: { PK: 'USER#sub_student_1', SK: 'PROFILE' },
      })
      .resolves({
        Item: {
          userId: 'sub_student_1',
          institutionId: 'inst_default',
          email: 'asha@campus.edu',
          fullName: 'Asha',
          role: 'STUDENT',
          accountStatus: 'ACTIVE',
          emailVerified: false,
          version: 1,
        },
      });
    ddbMock.on(TransactWriteCommand).resolves({});

    const service = new AuthService({
      cognitoClient: cognitoMock as unknown as CognitoIdentityProviderClient,
      docClient: ddbMock as unknown as DynamoDBDocumentClient,
      tableName: TABLE_NAME,
      clientId: CLIENT_ID,
      tokenVerifier: makeVerifier(),
    });

    const confirmed = await service.confirmSignup(
      { email: 'asha@campus.edu', otpCode: '123456' },
      'req-conf-1',
    );
    expect(confirmed.emailVerified).toBe(true);

    cognitoMock.on(ResendConfirmationCodeCommand).resolves({});
    const resent = await service.resendConfirmation({
      email: 'asha@campus.edu',
    });
    expect(resent.message).toContain('verification code');

    cognitoMock
      .on(ConfirmSignUpCommand)
      .rejects(
        new CodeMismatchException({ $metadata: {}, message: 'Invalid code' }),
      );
    await expect(
      service.confirmSignup(
        { email: 'asha@campus.edu', otpCode: '000000' },
        'req-conf-bad',
      ),
    ).rejects.toBeInstanceOf(ValidationError);

    cognitoMock
      .on(ConfirmSignUpCommand)
      .rejects(new ExpiredCodeException({ $metadata: {}, message: 'Expired' }));
    await expect(
      service.confirmSignup(
        { email: 'asha@campus.edu', otpCode: '111111' },
        'req-conf-exp',
      ),
    ).rejects.toBeInstanceOf(ValidationError);
  });

  it('runs USER_AUTH EMAIL_OTP login, token refresh, /me, and logout', async () => {
    ddbMock.on(UpdateCommand).resolves({ Attributes: { requestCount: 1 } });
    ddbMock
      .on(GetCommand, { Key: { PK: 'EMAIL#asha@campus.edu', SK: 'LOCK' } })
      .resolves({ Item: { userId: 'sub_student_1' } })
      .on(GetCommand, { Key: { PK: 'USER#sub_student_1', SK: 'PROFILE' } })
      .resolves({
        Item: {
          userId: 'sub_student_1',
          institutionId: 'inst_default',
          email: 'asha@campus.edu',
          fullName: 'Asha Sharma',
          role: 'STUDENT',
          accountStatus: 'ACTIVE',
          emailVerified: true,
          version: 2,
        },
      });
    ddbMock.on(PutCommand).resolves({});
    cognitoMock
      .on(InitiateAuthCommand, { AuthFlow: 'USER_AUTH' })
      .resolves({
        ChallengeName: 'EMAIL_OTP',
        Session: 'cognito-sess-1',
      })
      .on(RespondToAuthChallengeCommand)
      .resolves({
        AuthenticationResult: {
          AccessToken: 'valid-access-token',
          IdToken: 'valid-id-token',
          RefreshToken: 'valid-refresh-token-123456',
          ExpiresIn: 3600,
          TokenType: 'Bearer',
        },
      })
      .on(InitiateAuthCommand, { AuthFlow: 'REFRESH_TOKEN_AUTH' })
      .resolves({
        AuthenticationResult: {
          AccessToken: 'new-access-token',
          IdToken: 'new-id-token',
          ExpiresIn: 3600,
          TokenType: 'Bearer',
        },
      })
      .on(GlobalSignOutCommand)
      .resolves({})
      .on(RevokeTokenCommand)
      .resolves({});

    const service = new AuthService({
      cognitoClient: cognitoMock as unknown as CognitoIdentityProviderClient,
      docClient: ddbMock as unknown as DynamoDBDocumentClient,
      tableName: TABLE_NAME,
      clientId: CLIENT_ID,
      tokenVerifier: makeVerifier(),
    });

    const otpChallenge = await service.sendLoginOtp(
      { email: 'asha@campus.edu' },
      'req-login-1',
    );
    expect(otpChallenge).toMatchObject({
      challengeName: 'EMAIL_OTP',
      session: 'cognito-sess-1',
    });

    const verified = await service.verifyLoginOtp(
      {
        email: 'asha@campus.edu',
        session: 'cognito-sess-1',
        otpCode: '654321',
      },
      'req-login-2',
    );
    expect(verified.tokens.accessToken).toBe('valid-access-token');
    expect(verified.user.role).toBe('STUDENT');

    const refreshed = await service.refreshSession({
      refreshToken: 'valid-refresh-token-123456',
    });
    expect(refreshed.tokens.accessToken).toBe('new-access-token');

    const me = await service.getMe('Bearer valid-access-token');
    expect(me.user.userId).toBe('sub_student_1');

    const loggedOut = await service.logout(
      'Bearer valid-access-token',
      { refreshToken: 'valid-refresh-token-123456' },
      'req-logout-1',
    );
    expect(loggedOut.message).toContain('Signed out');
    expect(cognitoMock.commandCalls(GlobalSignOutCommand)).toHaveLength(1);
    expect(cognitoMock.commandCalls(RevokeTokenCommand)).toHaveLength(1);
  });

  it('rejects rate-limited OTP attempts (429), disabled/pending accounts (403), and wrong login OTP (401)', async () => {
    const service = new AuthService({
      cognitoClient: cognitoMock as unknown as CognitoIdentityProviderClient,
      docClient: ddbMock as unknown as DynamoDBDocumentClient,
      tableName: TABLE_NAME,
      clientId: CLIENT_ID,
      tokenVerifier: makeVerifier(),
    });

    // Rate limit exceeded -> 429
    ddbMock.on(UpdateCommand).resolves({ Attributes: { requestCount: 6 } });
    await expect(
      service.sendLoginOtp({ email: 'asha@campus.edu' }, 'req-rl-1'),
    ).rejects.toBeInstanceOf(RateLimitError);

    // Disabled / pending user -> 403
    ddbMock.on(UpdateCommand).resolves({ Attributes: { requestCount: 1 } });
    ddbMock
      .on(GetCommand, { Key: { PK: 'EMAIL#rec@acme.com', SK: 'LOCK' } })
      .resolves({ Item: { userId: 'sub_rec_1' } })
      .on(GetCommand, { Key: { PK: 'USER#sub_rec_1', SK: 'PROFILE' } })
      .resolves({
        Item: {
          userId: 'sub_rec_1',
          institutionId: 'inst_default',
          email: 'rec@acme.com',
          fullName: 'Rec',
          role: 'RECRUITER',
          accountStatus: 'PENDING_APPROVAL',
          emailVerified: true,
        },
      });
    await expect(
      service.sendLoginOtp({ email: 'rec@acme.com' }, 'req-pending-1'),
    ).rejects.toBeInstanceOf(ForbiddenError);

    // Wrong OTP challenge -> 401
    ddbMock
      .on(GetCommand, { Key: { PK: 'EMAIL#asha@campus.edu', SK: 'LOCK' } })
      .resolves({ Item: { userId: 'sub_student_1' } })
      .on(GetCommand, { Key: { PK: 'USER#sub_student_1', SK: 'PROFILE' } })
      .resolves({
        Item: {
          userId: 'sub_student_1',
          institutionId: 'inst_default',
          email: 'asha@campus.edu',
          fullName: 'Asha',
          role: 'STUDENT',
          accountStatus: 'ACTIVE',
          emailVerified: true,
        },
      });
    ddbMock.on(PutCommand).resolves({});
    cognitoMock
      .on(RespondToAuthChallengeCommand)
      .rejects(
        new NotAuthorizedException({ $metadata: {}, message: 'Incorrect OTP' }),
      );
    await expect(
      service.verifyLoginOtp(
        {
          email: 'asha@campus.edu',
          session: 'sess-1234567890',
          otpCode: '999999',
        },
        'req-bad-otp',
      ),
    ).rejects.toBeInstanceOf(UnauthorizedError);
  });

  it('blocks unverified existing user from login OTP, allows resendConfirmation, and syncs DynamoDB if Cognito is already CONFIRMED', async () => {
    ddbMock.on(UpdateCommand).resolves({ Attributes: { requestCount: 1 } });
    ddbMock
      .on(GetCommand, {
        Key: { PK: 'EMAIL#unverified@campus.edu', SK: 'LOCK' },
      })
      .resolves({ Item: { userId: 'sub_unver_1' } })
      .on(GetCommand, { Key: { PK: 'USER#sub_unver_1', SK: 'PROFILE' } })
      .resolves({
        Item: {
          userId: 'sub_unver_1',
          institutionId: 'inst_default',
          email: 'unverified@campus.edu',
          fullName: 'Unverified Student',
          role: 'STUDENT',
          accountStatus: 'ACTIVE',
          emailVerified: false,
          version: 1,
        },
      });
    ddbMock.on(TransactWriteCommand).resolves({});

    const service = new AuthService({
      cognitoClient: cognitoMock as unknown as CognitoIdentityProviderClient,
      docClient: ddbMock as unknown as DynamoDBDocumentClient,
      tableName: TABLE_NAME,
      clientId: CLIENT_ID,
      tokenVerifier: makeVerifier(),
    });

    // Unverified existing user cannot skip directly to login OTP
    await expect(
      service.sendLoginOtp(
        { email: 'unverified@campus.edu' },
        'req-unver-login',
      ),
    ).rejects.toThrow(/confirm your email verification code first/i);

    // Resend confirmation succeeds for unverified existing user
    cognitoMock.on(ResendConfirmationCodeCommand).resolves({});
    const resent = await service.resendConfirmation({
      email: 'unverified@campus.edu',
    });
    expect(resent.message).toContain('verification code');

    // If Cognito already shows CONFIRMED while DynamoDB lagged with emailVerified: false, confirmSignup syncs cleanly
    cognitoMock.on(ConfirmSignUpCommand).rejects(
      new NotAuthorizedException({
        $metadata: {},
        message: 'User cannot be confirmed. Current status is CONFIRMED',
      }),
    );
    const synced = await service.confirmSignup(
      { email: 'unverified@campus.edu', otpCode: '123456' },
      'req-sync-confirmed',
    );
    expect(synced.emailVerified).toBe(true);
  });

  it('maps Cognito/SES sandbox unverified-recipient InvalidParameterException cleanly to ValidationError', async () => {
    ddbMock.on(UpdateCommand).resolves({ Attributes: { requestCount: 1 } });
    ddbMock
      .on(GetCommand, { Key: { PK: 'EMAIL#sandbox@campus.edu', SK: 'LOCK' } })
      .resolves({ Item: undefined });
    cognitoMock.on(SignUpCommand).rejects(
      new InvalidParameterException({
        $metadata: {},
        message: 'Email address is not verified.',
      }),
    );

    const service = new AuthService({
      cognitoClient: cognitoMock as unknown as CognitoIdentityProviderClient,
      docClient: ddbMock as unknown as DynamoDBDocumentClient,
      tableName: TABLE_NAME,
      clientId: CLIENT_ID,
      tokenVerifier: makeVerifier(),
    });

    await expect(
      service.register(
        {
          email: 'sandbox@campus.edu',
          fullName: 'Sandbox User',
          role: 'STUDENT',
        },
        'req-ses-sandbox',
      ),
    ).rejects.toThrow(/Email delivery failed.*Amazon SES/i);
  });

  it('blocks unverified recipients in SES Sandbox Mode on register/resend without creating orphan users, and allows verified or production recipients', async () => {
    sesMock.reset();
    ddbMock.on(UpdateCommand).resolves({ Attributes: { requestCount: 1 } });
    ddbMock
      .on(GetCommand, {
        Key: { PK: 'EMAIL#newuser@campus.edu', SK: 'LOCK' },
      })
      .resolves({ Item: undefined });
    ddbMock.on(TransactWriteCommand).resolves({});
    cognitoMock
      .on(SignUpCommand)
      .resolves({ UserSub: 'sub_prod_1' })
      .on(ResendConfirmationCodeCommand)
      .resolves({
        CodeDeliveryDetails: {
          Destination: 'i***@g***',
          DeliveryMedium: 'EMAIL',
          AttributeName: 'email',
        },
      });

    // 1. SES Sandbox Mode (Max24HourSend = 200) + unverified recipient
    sesMock
      .on(GetSendQuotaCommand)
      .resolves({ Max24HourSend: 200, MaxSendRate: 1 })
      .on(GetIdentityVerificationAttributesCommand)
      .resolves({ VerificationAttributes: {} });

    const service = new AuthService({
      cognitoClient: cognitoMock as unknown as CognitoIdentityProviderClient,
      docClient: ddbMock as unknown as DynamoDBDocumentClient,
      tableName: TABLE_NAME,
      clientId: CLIENT_ID,
      sesClient: sesMock as unknown as SESClient,
      tokenVerifier: makeVerifier(),
    });

    await expect(
      service.register(
        {
          email: 'newuser@campus.edu',
          fullName: 'New User',
          role: 'STUDENT',
        },
        'req-sandbox-reg',
      ),
    ).rejects.toThrow(/Amazon SES Sandbox mode/i);
    expect(cognitoMock.commandCalls(SignUpCommand)).toHaveLength(0);

    await expect(
      service.resendConfirmation({ email: 'newuser@campus.edu' }),
    ).rejects.toThrow(/Amazon SES Sandbox mode/i);
    expect(
      cognitoMock.commandCalls(ResendConfirmationCodeCommand),
    ).toHaveLength(0);

    // 2. SES Sandbox Mode + verified recipient -> succeeds
    sesMock.on(GetIdentityVerificationAttributesCommand).resolves({
      VerificationAttributes: {
        'newuser@campus.edu': { VerificationStatus: 'Success' },
      },
    });
    const verifiedResend = await service.resendConfirmation({
      email: 'newuser@campus.edu',
    });
    expect(verifiedResend.message).toContain('verification code');
    expect(
      cognitoMock.commandCalls(ResendConfirmationCodeCommand),
    ).toHaveLength(1);

    // 3. SES Production Mode (Max24HourSend = 50000) -> allows new user registration
    sesMock
      .on(GetSendQuotaCommand)
      .resolves({ Max24HourSend: 50000, MaxSendRate: 14 });
    const prodReg = await service.register(
      {
        email: 'newuser@campus.edu',
        fullName: 'New User',
        role: 'STUDENT',
      },
      'req-prod-reg',
    );
    expect(prodReg.userId).toBe('sub_prod_1');

    // 4. Already confirmed user on resendConfirmation returns neutral response
    cognitoMock.on(ResendConfirmationCodeCommand).rejects(
      new InvalidParameterException({
        $metadata: {},
        message: 'User is already confirmed.',
      }),
    );
    const neutralRes = await service.resendConfirmation({
      email: 'newuser@campus.edu',
    });
    expect(neutralRes.message).toContain('If an unconfirmed account exists');
  });

  it('allows unverified recipients when emailDeliveryProvider is CUSTOM_EMAIL_SENDER even if SES is in Sandbox mode', async () => {
    ddbMock.on(UpdateCommand).resolves({ Attributes: { requestCount: 1 } });
    ddbMock.on(GetCommand).resolves({ Item: undefined });
    cognitoMock.on(SignUpCommand).resolves({ UserSub: 'sub_custom_1' });
    ddbMock.on(TransactWriteCommand).resolves({});
    sesMock
      .on(GetSendQuotaCommand)
      .resolves({ Max24HourSend: 200, MaxSendRate: 1 });
    sesMock
      .on(GetIdentityVerificationAttributesCommand)
      .resolves({ VerificationAttributes: {} });

    const service = new AuthService({
      cognitoClient: cognitoMock as unknown as CognitoIdentityProviderClient,
      docClient: ddbMock as unknown as DynamoDBDocumentClient,
      tableName: TABLE_NAME,
      clientId: CLIENT_ID,
      sesClient: sesMock as unknown as SESClient,
      emailDeliveryProvider: 'CUSTOM_EMAIL_SENDER',
      tokenVerifier: makeVerifier(),
    });

    const reg = await service.register(
      {
        email: 'unverified.pilot@college.edu',
        fullName: 'Pilot Student',
        role: 'STUDENT',
      },
      'req-custom-email-reg',
    );
    expect(reg.userId).toBe('sub_custom_1');
    expect(cognitoMock.commandCalls(SignUpCommand)).toHaveLength(1);
  });

  it('returns student academic profile fields (branch, cgpa, graduationYear) from getMe', async () => {
    ddbMock.on(GetCommand).resolves({
      Item: {
        PK: 'INST#inst_default',
        SK: 'USER#sub_student_1',
        entityType: 'USER',
        institutionId: 'inst_default',
        userId: 'sub_student_1',
        email: 'student@campus.edu',
        fullName: 'Asha Student',
        role: 'STUDENT',
        accountStatus: 'ACTIVE',
        emailVerified: true,
        branch: 'CSE',
        cgpa: 8.6,
        graduationYear: 2026,
      },
    });

    const service = new AuthService({
      cognitoClient: cognitoMock as unknown as CognitoIdentityProviderClient,
      docClient: ddbMock as unknown as DynamoDBDocumentClient,
      tableName: TABLE_NAME,
      clientId: CLIENT_ID,
      tokenVerifier: makeVerifier('sub_student_1'),
    });

    const me = await service.getMe('Bearer valid-access-token');
    expect(me.user.branch).toBe('CSE');
    expect(me.user.cgpa).toBe(8.6);
    expect(me.user.graduationYear).toBe(2026);
  });
});
