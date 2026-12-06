import { CognitoJwtVerifier } from 'aws-jwt-verify';
import { GetCommand, type DynamoDBDocumentClient } from '@aws-sdk/lib-dynamodb';
import { userKeys } from '../repositories/keys.js';
import type { UserProfileRecord } from '../repositories/base-repository.js';
import {
  ForbiddenError,
  UnauthorizedError,
} from '../shared/errors/app-error.js';
import type { AuthActor } from './auth-context.js';

export interface VerifiedAccessToken {
  sub: string;
  clientId: string;
  exp: number;
}

export interface CognitoTokenVerifier {
  verifyAccessToken(token: string): Promise<VerifiedAccessToken>;
}

export function createCognitoJwtVerifier(
  userPoolId: string,
  clientId: string,
): CognitoTokenVerifier {
  const verifier = CognitoJwtVerifier.create({
    userPoolId,
    tokenUse: 'access',
    clientId,
  });

  return {
    async verifyAccessToken(token: string): Promise<VerifiedAccessToken> {
      const payload = await verifier.verify(token);
      return {
        sub: payload.sub,
        clientId: payload.client_id,
        exp: payload.exp,
      };
    },
  };
}

export function extractBearerToken(authorizationHeader?: string): string {
  if (!authorizationHeader) {
    throw new UnauthorizedError('Missing Authorization header');
  }
  const match = /^Bearer\s+(\S+)$/i.exec(authorizationHeader.trim());
  const token = match?.[1];
  if (!token) {
    throw new UnauthorizedError('Invalid Authorization bearer format');
  }
  return token;
}

export interface AuthenticatedContext {
  actor: AuthActor;
  profile: UserProfileRecord & {
    emailVerified?: boolean;
    companyName?: string;
    enrollmentNumber?: string;
    branch?: string;
    cgpa?: number;
    graduationYear?: number;
  };
  accessToken: string;
}

/**
 * Verifies the Cognito JWT access token and resolves the authoritative
 * DynamoDB user profile, enforcing ACTIVE and emailVerified checks.
 */
export async function authenticateRequest(input: {
  authorizationHeader?: string;
  docClient: DynamoDBDocumentClient;
  tableName: string;
  tokenVerifier: CognitoTokenVerifier;
}): Promise<AuthenticatedContext> {
  const accessToken = extractBearerToken(input.authorizationHeader);

  let verified: VerifiedAccessToken;
  try {
    verified = await input.tokenVerifier.verifyAccessToken(accessToken);
  } catch {
    throw new UnauthorizedError('Invalid or expired access token');
  }

  const profileRes = await input.docClient.send(
    new GetCommand({
      TableName: input.tableName,
      Key: userKeys(verified.sub),
      ConsistentRead: true,
    }),
  );

  const profile = profileRes?.Item as
    | (UserProfileRecord & {
        emailVerified?: boolean;
        companyName?: string;
        enrollmentNumber?: string;
        branch?: string;
        cgpa?: number;
        graduationYear?: number;
      })
    | undefined;

  if (!profile) {
    throw new UnauthorizedError('User profile not found');
  }

  if (profile.accountStatus !== 'ACTIVE') {
    throw new ForbiddenError(
      profile.accountStatus === 'PENDING_APPROVAL'
        ? 'Account is pending TPO approval'
        : 'Account is disabled',
    );
  }

  if (profile.emailVerified === false) {
    throw new ForbiddenError('Email verification is required');
  }

  return {
    actor: {
      userId: profile.userId,
      institutionId: profile.institutionId,
      role: profile.role,
      accountStatus: profile.accountStatus,
      email: profile.email,
    },
    profile,
    accessToken,
  };
}
