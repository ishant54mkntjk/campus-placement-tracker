import {
  AdminDeleteUserCommand,
  CodeMismatchException,
  ConfirmSignUpCommand,
  ExpiredCodeException,
  GlobalSignOutCommand,
  InitiateAuthCommand,
  InvalidParameterException,
  LimitExceededException,
  NotAuthorizedException,
  ResendConfirmationCodeCommand,
  RespondToAuthChallengeCommand,
  RevokeTokenCommand,
  SignUpCommand,
  TooManyRequestsException,
  UserNotConfirmedException,
  UserNotFoundException,
  UsernameExistsException,
  type CognitoIdentityProviderClient,
} from '@aws-sdk/client-cognito-identity-provider';
import type { SESClient } from '@aws-sdk/client-ses';
import type { DynamoDBDocumentClient } from '@aws-sdk/lib-dynamodb';
import { type ZodType } from 'zod';
import {
  buildEmailOtpInitiateAuthInput,
  buildEmailOtpVerifyChallengeInput,
} from '../integrations/cognito/client.js';
import { checkSesRecipientDeliveryAllowed } from '../integrations/ses/client.js';
import {
  authenticateRequest,
  type CognitoTokenVerifier,
} from '../middleware/jwt-verifier.js';
import { writeAuditLog } from '../repositories/audit-repository.js';
import { findUserByEmailAuthoritative } from '../repositories/base-repository.js';
import { normalizeEmail } from '../repositories/keys.js';
import { consumeRateLimit } from '../repositories/rate-limit-repository.js';
import {
  createUserWithAuditTransaction,
  findEmailLock,
  markUserEmailVerifiedWithAudit,
  type ExtendedUserProfileRecord,
} from '../repositories/user-repository.js';
import {
  AppError,
  ConflictError,
  ForbiddenError,
  RateLimitError,
  UnauthorizedError,
  ValidationError,
} from '../shared/errors/app-error.js';
import type { Logger } from '../shared/logger/logger.js';
import {
  confirmSignupSchema,
  logoutSchema,
  refreshTokenSchema,
  registerSchema,
  resendConfirmationSchema,
  sendLoginOtpSchema,
  verifyLoginOtpSchema,
} from '../validators/auth.js';

export interface AuthServiceDeps {
  cognitoClient: CognitoIdentityProviderClient;
  docClient: DynamoDBDocumentClient;
  tableName: string;
  clientId: string;
  tokenVerifier: CognitoTokenVerifier;
  userPoolId?: string;
  sesClient?: SESClient;
  emailDeliveryProvider?: 'SES' | 'CUSTOM_EMAIL_SENDER';
  logger?: Logger;
}

export interface SafeUserView {
  userId: string;
  institutionId: string;
  email: string;
  fullName: string;
  role: ExtendedUserProfileRecord['role'];
  accountStatus: ExtendedUserProfileRecord['accountStatus'];
  emailVerified: boolean;
  branch?: string;
  cgpa?: number;
  graduationYear?: number;
  companyName?: string;
  enrollmentNumber?: string;
}

function toSafeUserView(
  profile: ExtendedUserProfileRecord & {
    emailVerified?: boolean;
    branch?: string;
    cgpa?: number;
    graduationYear?: number;
    companyName?: string;
    enrollmentNumber?: string;
  },
): SafeUserView {
  return {
    userId: profile.userId,
    institutionId: profile.institutionId,
    email: profile.email,
    fullName: profile.fullName,
    role: profile.role,
    accountStatus: profile.accountStatus,
    emailVerified: profile.emailVerified ?? true,
    ...(profile.branch !== undefined ? { branch: profile.branch } : {}),
    ...(profile.cgpa !== undefined ? { cgpa: profile.cgpa } : {}),
    ...(profile.graduationYear !== undefined
      ? { graduationYear: profile.graduationYear }
      : {}),
    ...(profile.companyName ? { companyName: profile.companyName } : {}),
    ...(profile.enrollmentNumber
      ? { enrollmentNumber: profile.enrollmentNumber }
      : {}),
  };
}

function parseInput<T>(schema: ZodType<T>, rawInput: unknown): T {
  const parsed = schema.safeParse(rawInput);
  if (!parsed.success) {
    const fieldErrors: Record<string, string[]> = {};
    for (const issue of parsed.error.issues) {
      const key = issue.path.join('.') || '_root';
      const list = fieldErrors[key] ?? [];
      list.push(issue.message);
      fieldErrors[key] = list;
    }
    throw new ValidationError('Request validation failed', fieldErrors);
  }
  return parsed.data;
}

function mapCognitoAuthError(error: unknown): unknown {
  if (error instanceof UsernameExistsException) {
    return new ConflictError('An account with this email already exists');
  }
  if (
    error instanceof CodeMismatchException ||
    error instanceof ExpiredCodeException
  ) {
    return new ValidationError('Invalid or expired OTP code');
  }
  if (error instanceof UserNotConfirmedException) {
    return new ForbiddenError(
      'Please confirm your email verification code first',
    );
  }
  if (error instanceof NotAuthorizedException) {
    return new UnauthorizedError('Invalid authentication credentials or OTP');
  }
  if (
    error instanceof TooManyRequestsException ||
    error instanceof LimitExceededException
  ) {
    return new RateLimitError('Too many authentication attempts. Try later.');
  }
  if (
    error instanceof InvalidParameterException ||
    (error instanceof Error && error.name === 'MessageRejected')
  ) {
    const msg = error.message ?? '';
    if (/not verified|message ?rejected|email|ses/i.test(msg)) {
      return new ValidationError(
        'Email delivery failed: verify the sender and recipient email address in Amazon SES (or exit SES Sandbox mode).',
      );
    }
    return new ValidationError('Invalid authentication request parameters.');
  }
  return error;
}

export class AuthService {
  private readonly deps: AuthServiceDeps;

  constructor(deps: AuthServiceDeps) {
    this.deps = deps;
  }

  private async assertSesDeliveryAllowed(emailLower: string): Promise<void> {
    if (this.deps.emailDeliveryProvider === 'CUSTOM_EMAIL_SENDER') {
      return;
    }
    if (!this.deps.sesClient) {
      return;
    }
    const check = await checkSesRecipientDeliveryAllowed(
      this.deps.sesClient,
      emailLower,
      this.deps.logger,
    );
    if (!check.allowed) {
      throw new AppError(
        503,
        'EMAIL_DELIVERY_RESTRICTED',
        'Email delivery is currently restricted by Amazon SES Sandbox mode. Verify this recipient email in Amazon SES or wait for AWS SES production access approval.',
      );
    }
  }

  public async register(rawInput: unknown, requestId: string) {
    const input = parseInput(registerSchema, rawInput);
    const emailLower = normalizeEmail(input.email);

    await consumeRateLimit(this.deps.docClient, this.deps.tableName, {
      scope: 'AUTH_REGISTER',
      actorKey: emailLower,
      maxRequests: 5,
      windowSeconds: 600,
    });

    const existingLock = await findEmailLock(
      this.deps.docClient,
      this.deps.tableName,
      emailLower,
    );
    if (existingLock) {
      throw new ConflictError('An account with this email already exists');
    }

    await this.assertSesDeliveryAllowed(emailLower);

    let userSub: string | undefined;
    try {
      const signUpRes = await this.deps.cognitoClient.send(
        new SignUpCommand({
          ClientId: this.deps.clientId,
          Username: emailLower,
          UserAttributes: [
            { Name: 'email', Value: emailLower },
            { Name: 'name', Value: input.fullName },
          ],
        }),
      );
      userSub = signUpRes.UserSub;
    } catch (error) {
      throw mapCognitoAuthError(error);
    }

    if (!userSub) {
      throw new Error('Cognito SignUp did not return a UserSub');
    }

    const accountStatus =
      input.role === 'RECRUITER' ? 'PENDING_APPROVAL' : 'ACTIVE';
    const nowIso = new Date().toISOString();

    try {
      const record = await createUserWithAuditTransaction(
        this.deps.docClient,
        this.deps.tableName,
        {
          userId: userSub,
          institutionId: input.institutionId,
          email: emailLower,
          fullName: input.fullName,
          role: input.role,
          accountStatus,
          emailVerified: false,
          companyName: input.companyName,
          enrollmentNumber: input.enrollmentNumber,
          requestId,
          action: 'USER_REGISTERED',
          nowIso,
        },
      );

      return {
        ...toSafeUserView(record),
        message: 'Verification OTP sent to your email.',
      };
    } catch (error) {
      if (this.deps.userPoolId) {
        await this.deps.cognitoClient
          .send(
            new AdminDeleteUserCommand({
              UserPoolId: this.deps.userPoolId,
              Username: emailLower,
            }),
          )
          .catch((cleanupErr) => {
            this.deps.logger?.warn('Compensating Cognito user cleanup failed', {
              requestId,
              cleanupErr,
            });
          });
      }
      throw error;
    }
  }

  public async confirmSignup(rawInput: unknown, requestId: string) {
    const input = parseInput(confirmSignupSchema, rawInput);
    const emailLower = normalizeEmail(input.email);

    await consumeRateLimit(this.deps.docClient, this.deps.tableName, {
      scope: 'AUTH_CONFIRM',
      actorKey: emailLower,
      maxRequests: 5,
      windowSeconds: 600,
    });

    try {
      await this.deps.cognitoClient.send(
        new ConfirmSignUpCommand({
          ClientId: this.deps.clientId,
          Username: emailLower,
          ConfirmationCode: input.otpCode,
        }),
      );
    } catch (error) {
      const alreadyConfirmedInCognito =
        error instanceof NotAuthorizedException &&
        /current status is confirmed/i.test(error.message ?? '');
      if (!alreadyConfirmedInCognito) {
        throw mapCognitoAuthError(error);
      }
    }

    const profile = (await findUserByEmailAuthoritative(
      this.deps.docClient,
      this.deps.tableName,
      emailLower,
    )) as ExtendedUserProfileRecord | null;

    if (!profile) {
      throw new UnauthorizedError('User profile not found');
    }

    const nowIso = new Date().toISOString();
    if (!profile.emailVerified) {
      await markUserEmailVerifiedWithAudit(
        this.deps.docClient,
        this.deps.tableName,
        {
          userId: profile.userId,
          institutionId: profile.institutionId,
          expectedVersion: profile.version,
          requestId,
          nowIso,
        },
      );
    }

    return {
      email: profile.email,
      emailVerified: true,
      accountStatus: profile.accountStatus,
      message:
        profile.accountStatus === 'PENDING_APPROVAL'
          ? 'Email verified. Your recruiter account is awaiting TPO approval.'
          : 'Email verified. You may now sign in.',
    };
  }

  public async resendConfirmation(rawInput: unknown) {
    const input = parseInput(resendConfirmationSchema, rawInput);
    const emailLower = normalizeEmail(input.email);

    await consumeRateLimit(this.deps.docClient, this.deps.tableName, {
      scope: 'AUTH_RESEND',
      actorKey: emailLower,
      maxRequests: 3,
      windowSeconds: 600,
    });

    await this.assertSesDeliveryAllowed(emailLower);

    try {
      await this.deps.cognitoClient.send(
        new ResendConfirmationCodeCommand({
          ClientId: this.deps.clientId,
          Username: emailLower,
        }),
      );
    } catch (error) {
      const alreadyConfirmed =
        error instanceof InvalidParameterException &&
        /already confirmed/i.test(error.message ?? '');
      if (error instanceof UserNotFoundException || alreadyConfirmed) {
        return {
          message:
            'If an unconfirmed account exists, a new verification code has been sent.',
        };
      }
      throw mapCognitoAuthError(error);
    }

    return {
      message:
        'If an unconfirmed account exists, a new verification code has been sent.',
    };
  }

  public async sendLoginOtp(rawInput: unknown, requestId: string) {
    const input = parseInput(sendLoginOtpSchema, rawInput);
    const emailLower = normalizeEmail(input.email);

    await consumeRateLimit(this.deps.docClient, this.deps.tableName, {
      scope: 'OTP_SEND',
      actorKey: emailLower,
      maxRequests: 5,
      windowSeconds: 600,
    });

    const profile = (await findUserByEmailAuthoritative(
      this.deps.docClient,
      this.deps.tableName,
      emailLower,
    )) as ExtendedUserProfileRecord | null;

    if (!profile) {
      throw new UnauthorizedError('Invalid email or unable to initiate login');
    }

    if (profile.emailVerified === false) {
      throw new ForbiddenError(
        'Please confirm your email verification code first',
      );
    }

    if (profile.accountStatus !== 'ACTIVE') {
      throw new ForbiddenError(
        profile.accountStatus === 'PENDING_APPROVAL'
          ? 'Account is pending TPO approval'
          : 'Account is disabled',
      );
    }

    await this.assertSesDeliveryAllowed(emailLower);

    let authRes;
    try {
      authRes = await this.deps.cognitoClient.send(
        new InitiateAuthCommand(
          buildEmailOtpInitiateAuthInput({
            clientId: this.deps.clientId,
            email: emailLower,
          }),
        ),
      );
    } catch (error) {
      throw mapCognitoAuthError(error);
    }

    if (!authRes.Session) {
      throw new Error(
        'Cognito InitiateAuth did not return a challenge session',
      );
    }

    await writeAuditLog(this.deps.docClient, this.deps.tableName, {
      institutionId: profile.institutionId,
      entityType: 'USER',
      entityId: profile.userId,
      actorId: profile.userId,
      action: 'LOGIN_OTP_REQUESTED',
      requestId,
      summary: 'Requested EMAIL_OTP login challenge',
    });

    return {
      challengeName: authRes.ChallengeName ?? 'EMAIL_OTP',
      session: authRes.Session,
      message: 'Login OTP sent to your email.',
    };
  }

  public async verifyLoginOtp(rawInput: unknown, requestId: string) {
    const input = parseInput(verifyLoginOtpSchema, rawInput);
    const emailLower = normalizeEmail(input.email);

    await consumeRateLimit(this.deps.docClient, this.deps.tableName, {
      scope: 'OTP_VERIFY',
      actorKey: emailLower,
      maxRequests: 5,
      windowSeconds: 600,
    });

    const profile = (await findUserByEmailAuthoritative(
      this.deps.docClient,
      this.deps.tableName,
      emailLower,
    )) as ExtendedUserProfileRecord | null;

    if (!profile) {
      throw new UnauthorizedError('Invalid authentication credentials or OTP');
    }

    if (profile.accountStatus !== 'ACTIVE') {
      throw new ForbiddenError('Account is not active');
    }

    let challengeRes;
    try {
      challengeRes = await this.deps.cognitoClient.send(
        new RespondToAuthChallengeCommand(
          buildEmailOtpVerifyChallengeInput({
            clientId: this.deps.clientId,
            email: emailLower,
            session: input.session,
            otpCode: input.otpCode,
          }),
        ),
      );
    } catch (error) {
      await writeAuditLog(this.deps.docClient, this.deps.tableName, {
        institutionId: profile.institutionId,
        entityType: 'USER',
        entityId: profile.userId,
        actorId: profile.userId,
        action: 'LOGIN_FAILED',
        requestId,
        summary: 'EMAIL_OTP verification failed',
      });
      throw mapCognitoAuthError(error);
    }

    const authResult = challengeRes.AuthenticationResult;
    if (
      !authResult?.AccessToken ||
      !authResult.IdToken ||
      !authResult.RefreshToken
    ) {
      throw new UnauthorizedError('Incomplete Cognito authentication result');
    }

    await writeAuditLog(this.deps.docClient, this.deps.tableName, {
      institutionId: profile.institutionId,
      entityType: 'USER',
      entityId: profile.userId,
      actorId: profile.userId,
      action: 'LOGIN_SUCCEEDED',
      requestId,
      summary: `User signed in via EMAIL_OTP (${profile.role})`,
    });

    return {
      tokens: {
        accessToken: authResult.AccessToken,
        idToken: authResult.IdToken,
        refreshToken: authResult.RefreshToken,
        expiresIn: authResult.ExpiresIn ?? 3600,
        tokenType: authResult.TokenType ?? 'Bearer',
      },
      user: toSafeUserView(profile),
    };
  }

  public async refreshSession(rawInput: unknown) {
    const input = parseInput(refreshTokenSchema, rawInput);

    try {
      const res = await this.deps.cognitoClient.send(
        new InitiateAuthCommand({
          AuthFlow: 'REFRESH_TOKEN_AUTH',
          ClientId: this.deps.clientId,
          AuthParameters: {
            REFRESH_TOKEN: input.refreshToken,
          },
        }),
      );

      const authResult = res.AuthenticationResult;
      if (!authResult?.AccessToken || !authResult.IdToken) {
        throw new UnauthorizedError('Unable to refresh session');
      }

      return {
        tokens: {
          accessToken: authResult.AccessToken,
          idToken: authResult.IdToken,
          expiresIn: authResult.ExpiresIn ?? 3600,
          tokenType: authResult.TokenType ?? 'Bearer',
        },
      };
    } catch (error) {
      throw mapCognitoAuthError(error);
    }
  }

  public async getMe(authorizationHeader?: string) {
    const ctx = await authenticateRequest({
      authorizationHeader,
      docClient: this.deps.docClient,
      tableName: this.deps.tableName,
      tokenVerifier: this.deps.tokenVerifier,
    });

    return {
      user: toSafeUserView(ctx.profile as ExtendedUserProfileRecord),
    };
  }

  public async logout(
    authorizationHeader: string | undefined,
    rawInput: unknown,
    requestId: string,
  ) {
    const input = parseInput(logoutSchema, rawInput ?? {});
    const ctx = await authenticateRequest({
      authorizationHeader,
      docClient: this.deps.docClient,
      tableName: this.deps.tableName,
      tokenVerifier: this.deps.tokenVerifier,
    });

    try {
      await this.deps.cognitoClient.send(
        new GlobalSignOutCommand({
          AccessToken: ctx.accessToken,
        }),
      );
      if (input.refreshToken) {
        await this.deps.cognitoClient.send(
          new RevokeTokenCommand({
            ClientId: this.deps.clientId,
            Token: input.refreshToken,
          }),
        );
      }
    } catch (error) {
      throw mapCognitoAuthError(error);
    }

    await writeAuditLog(this.deps.docClient, this.deps.tableName, {
      institutionId: ctx.actor.institutionId,
      entityType: 'USER',
      entityId: ctx.actor.userId,
      actorId: ctx.actor.userId,
      action: 'USER_LOGOUT',
      requestId,
      summary: 'User signed out globally',
    });

    return {
      message: 'Signed out successfully.',
    };
  }
}
