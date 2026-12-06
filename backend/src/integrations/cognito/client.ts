import {
  CognitoIdentityProviderClient,
  type InitiateAuthCommandInput,
  type RespondToAuthChallengeCommandInput,
} from '@aws-sdk/client-cognito-identity-provider';
import { normalizeEmail } from '../../repositories/keys.js';
import { ValidationError } from '../../shared/errors/app-error.js';

export function createCognitoClient(
  region: string,
): CognitoIdentityProviderClient {
  return new CognitoIdentityProviderClient({ region });
}

/**
 * Initiates Cognito passwordless USER_AUTH with EMAIL_OTP.
 * Never falls back to password-based auth.
 */
export function buildEmailOtpInitiateAuthInput(input: {
  clientId: string;
  email: string;
}): InitiateAuthCommandInput {
  if (!input.clientId.trim()) {
    throw new ValidationError('Cognito clientId is required');
  }

  return {
    AuthFlow: 'USER_AUTH',
    ClientId: input.clientId,
    AuthParameters: {
      USERNAME: normalizeEmail(input.email),
      PREFERRED_CHALLENGE: 'EMAIL_OTP',
    },
  };
}

export function buildEmailOtpVerifyChallengeInput(input: {
  clientId: string;
  email: string;
  session: string;
  otpCode: string;
}): RespondToAuthChallengeCommandInput {
  if (
    !input.clientId.trim() ||
    !input.session.trim() ||
    !input.otpCode.trim()
  ) {
    throw new ValidationError('clientId, session, and otpCode are required');
  }

  return {
    ChallengeName: 'EMAIL_OTP',
    ClientId: input.clientId,
    Session: input.session,
    ChallengeResponses: {
      USERNAME: normalizeEmail(input.email),
      EMAIL_OTP_CODE: input.otpCode.trim(),
    },
  };
}
