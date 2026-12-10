import crypto from 'node:crypto';
import { pathToFileURL } from 'node:url';
import {
  AdminCreateUserCommand,
  AdminDeleteUserCommand,
  AdminGetUserCommand,
  AdminSetUserPasswordCommand,
  type CognitoIdentityProviderClient,
} from '@aws-sdk/client-cognito-identity-provider';
import { GetCommand, type DynamoDBDocumentClient } from '@aws-sdk/lib-dynamodb';
import { z } from 'zod';
import { createCognitoClient } from '../src/integrations/cognito/client.js';
import type { UserProfileRecord } from '../src/repositories/base-repository.js';
import { createDynamoDbClients } from '../src/repositories/dynamodb-client.js';
import { normalizeEmail, userKeys } from '../src/repositories/keys.js';
import {
  createUserWithAuditTransaction,
  findEmailLock,
} from '../src/repositories/user-repository.js';
import { parseBackendEnv } from '../src/shared/config/env.js';

const bootstrapInputSchema = z.object({
  email: z.string().trim().email('TPO_EMAIL must be a valid email address'),
  fullName: z
    .string()
    .trim()
    .min(2, 'TPO_NAME must be at least 2 non-whitespace characters')
    .max(120, 'TPO_NAME must be at most 120 characters'),
  institutionId: z
    .string()
    .trim()
    .regex(
      /^[A-Za-z0-9_-]{3,64}$/,
      'TPO_INSTITUTION must be explicitly set (3-64 alphanumeric, underscore, or hyphen characters)',
    ),
  tableName: z.string().trim().min(1, 'DYNAMODB_TABLE_NAME is required'),
  userPoolId: z.string().trim().min(1, 'COGNITO_USER_POOL_ID is required'),
  awsRegion: z.string().trim().min(1, 'AWS_REGION is required'),
});

export interface BootstrapTpoAdminConfig {
  email: string;
  fullName: string;
  institutionId: string;
  tableName: string;
  userPoolId: string;
  awsRegion: string;
}

export interface BootstrapTpoAdminResult {
  status: 'BOOTSTRAPPED' | 'ALREADY_PROVISIONED';
  userId: string;
  email: string;
  institutionId: string;
}

export function validateBootstrapConfig(
  rawEnv: NodeJS.ProcessEnv = process.env,
): BootstrapTpoAdminConfig {
  const backendEnv = parseBackendEnv(rawEnv);
  const parsed = bootstrapInputSchema.safeParse({
    email: rawEnv.TPO_EMAIL ?? '',
    fullName: rawEnv.TPO_NAME ?? '',
    institutionId: rawEnv.TPO_INSTITUTION ?? '',
    tableName: backendEnv.DYNAMODB_TABLE_NAME ?? '',
    userPoolId: backendEnv.COGNITO_USER_POOL_ID ?? '',
    awsRegion: backendEnv.AWS_REGION ?? '',
  });

  if (!parsed.success) {
    const details = parsed.error.issues
      .map((i) => `${i.path.join('.')}: ${i.message}`)
      .join('; ');
    throw new Error(`Invalid TPO_ADMIN bootstrap configuration: ${details}`);
  }

  return {
    ...parsed.data,
    email: normalizeEmail(parsed.data.email),
  };
}

function isCognitoUserNotFound(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const name = (err as { name?: string }).name;
  return name === 'UserNotFoundException';
}

export async function bootstrapTpoAdmin(deps: {
  config: BootstrapTpoAdminConfig;
  cognito: Pick<CognitoIdentityProviderClient, 'send'>;
  docClient: DynamoDBDocumentClient;
}): Promise<BootstrapTpoAdminResult> {
  const { config, cognito, docClient } = deps;

  // 1. Inspect existing Cognito user (by normalized email username)
  let existingCognitoSub: string | null = null;
  let existingCognitoEmail: string | null = null;
  try {
    const existing = await cognito.send(
      new AdminGetUserCommand({
        UserPoolId: config.userPoolId,
        Username: config.email,
      }),
    );
    existingCognitoSub =
      existing.UserAttributes?.find((a) => a.Name === 'sub')?.Value ?? null;
    const rawAttrEmail =
      existing.UserAttributes?.find((a) => a.Name === 'email')?.Value ?? null;
    existingCognitoEmail = rawAttrEmail ? normalizeEmail(rawAttrEmail) : null;
    if (!existingCognitoSub) {
      throw new Error(
        `Existing Cognito user for ${config.email} is missing a sub attribute`,
      );
    }
  } catch (err) {
    if (!isCognitoUserNotFound(err)) {
      throw err;
    }
  }

  // 2. Inspect existing DynamoDB email lock and profile
  const emailLock = await findEmailLock(
    docClient,
    config.tableName,
    config.email,
  );
  const lookupUserId = emailLock?.userId ?? existingCognitoSub;
  let existingProfile: UserProfileRecord | null = null;
  if (lookupUserId) {
    const profileRes = await docClient.send(
      new GetCommand({
        TableName: config.tableName,
        Key: userKeys(lookupUserId),
        ConsistentRead: true,
      }),
    );
    existingProfile =
      (profileRes.Item as UserProfileRecord | undefined) ?? null;
  }

  // 3. Evaluate pre-existing state safely without overwriting or adopting mismatched accounts
  if (existingCognitoSub) {
    if (!emailLock || !existingProfile) {
      throw new Error(
        `Cognito user already exists for ${config.email} (sub=${existingCognitoSub}), but no matching DynamoDB USER/EMAIL_LOCK profile was found. Refusing to adopt or overwrite existing Cognito account.`,
      );
    }

    if (
      emailLock.userId !== existingCognitoSub ||
      existingProfile.userId !== existingCognitoSub
    ) {
      throw new Error(
        `Identity mismatch for ${config.email}: Cognito sub (${existingCognitoSub}) does not match DynamoDB userId (${existingProfile.userId}).`,
      );
    }

    if (existingCognitoEmail && existingCognitoEmail !== config.email) {
      throw new Error(
        `Email mismatch for Cognito user ${existingCognitoSub}: expected ${config.email}, found ${existingCognitoEmail}.`,
      );
    }

    if (existingProfile.role !== 'TPO_ADMIN') {
      throw new Error(
        `Existing account for ${config.email} has role ${existingProfile.role}, expected TPO_ADMIN. Refusing to overwrite role.`,
      );
    }

    if (existingProfile.institutionId !== config.institutionId) {
      throw new Error(
        `Institution mismatch for ${config.email}: existing account belongs to ${existingProfile.institutionId}, cannot provision for ${config.institutionId}.`,
      );
    }

    if (existingProfile.accountStatus !== 'ACTIVE') {
      throw new Error(
        `Existing TPO_ADMIN for ${config.email} has status ${existingProfile.accountStatus}. Refusing to overwrite account status.`,
      );
    }

    return {
      status: 'ALREADY_PROVISIONED',
      userId: existingCognitoSub,
      email: config.email,
      institutionId: config.institutionId,
    };
  }

  if (emailLock || existingProfile) {
    throw new Error(
      `DynamoDB already contains an account for ${config.email} without a matching Cognito user. Refusing to overwrite existing DynamoDB state.`,
    );
  }

  // 4. Create Cognito user with MessageAction: 'SUPPRESS' and operator-trusted email_verified=true
  // Security note: email_verified='true' is ONLY appropriate here because this CLI is run manually
  // by an authorized operator provisioning an explicitly trusted institutional TPO_ADMIN email.
  const created = await cognito.send(
    new AdminCreateUserCommand({
      UserPoolId: config.userPoolId,
      Username: config.email,
      MessageAction: 'SUPPRESS',
      UserAttributes: [
        { Name: 'email', Value: config.email },
        { Name: 'email_verified', Value: 'true' },
        { Name: 'name', Value: config.fullName },
      ],
    }),
  );

  const sub = created.User?.Attributes?.find((a) => a.Name === 'sub')?.Value;
  if (!sub) {
    // Compensating delete in case Cognito created the user without returning sub
    try {
      await cognito.send(
        new AdminDeleteUserCommand({
          UserPoolId: config.userPoolId,
          Username: config.email,
        }),
      );
    } catch {
      // Preserve primary missing-sub error
    }
    throw new Error('Cognito AdminCreateUser did not return user sub');
  }

  // Transition FORCE_CHANGE_PASSWORD -> CONFIRMED so passwordless EMAIL_OTP USER_AUTH works immediately.
  if (created.User?.UserStatus === 'FORCE_CHANGE_PASSWORD') {
    const ephemeralPassword = `${crypto.randomBytes(24).toString('base64url')}Aa1!`;
    await cognito.send(
      new AdminSetUserPasswordCommand({
        UserPoolId: config.userPoolId,
        Username: config.email,
        Password: ephemeralPassword,
        Permanent: true,
      }),
    );
  }

  // 5. Create DynamoDB USER + EMAIL_LOCK + AUDIT transaction; compensate on failure
  try {
    await createUserWithAuditTransaction(docClient, config.tableName, {
      userId: sub,
      institutionId: config.institutionId,
      email: config.email,
      fullName: config.fullName,
      role: 'TPO_ADMIN',
      accountStatus: 'ACTIVE',
      emailVerified: true,
      requestId: crypto.randomUUID(),
      action: 'TPO_ADMIN_BOOTSTRAPPED',
      nowIso: new Date().toISOString(),
    });
  } catch (txError) {
    const txMessage =
      txError instanceof Error ? txError.message : String(txError);
    let cleanupMessage: string | null = null;
    try {
      await cognito.send(
        new AdminDeleteUserCommand({
          UserPoolId: config.userPoolId,
          Username: config.email,
        }),
      );
    } catch (cleanupError) {
      cleanupMessage =
        cleanupError instanceof Error
          ? cleanupError.message
          : String(cleanupError);
    }

    if (cleanupMessage !== null) {
      throw new Error(
        `DynamoDB TPO_ADMIN transaction failed (${txMessage}) AND compensating Cognito AdminDeleteUser failed (${cleanupMessage}). Manual cleanup required for ${config.email} (sub=${sub}).`,
        { cause: txError },
      );
    }

    throw new Error(
      `DynamoDB TPO_ADMIN transaction failed (${txMessage}). Rolled back newly created Cognito user ${config.email}.`,
      { cause: txError },
    );
  }

  return {
    status: 'BOOTSTRAPPED',
    userId: sub,
    email: config.email,
    institutionId: config.institutionId,
  };
}

/**
 * Operator-only CLI script to provision the initial TPO_ADMIN account.
 * Requires an explicit TPO_INSTITUTION (no default fallback) and an operator-trusted TPO_EMAIL.
 *
 * Usage:
 *   AWS_REGION=ap-south-1 DYNAMODB_TABLE_NAME=... COGNITO_USER_POOL_ID=... \
 *   TPO_EMAIL=tpo@college.edu TPO_NAME="Placement Officer" TPO_INSTITUTION=inst_mit \
 *   npx tsx scripts/bootstrap-tpo-admin.ts
 */
async function main(): Promise<void> {
  const config = validateBootstrapConfig(process.env);
  const cognito = createCognitoClient(config.awsRegion);
  const { docClient } = createDynamoDbClients(config.awsRegion);

  const result = await bootstrapTpoAdmin({ config, cognito, docClient });
  if (result.status === 'ALREADY_PROVISIONED') {
    console.log(
      `TPO_ADMIN already provisioned for ${result.email} (userId=${result.userId}, institutionId=${result.institutionId})`,
    );
  } else {
    console.log(
      `Bootstrapped TPO_ADMIN ${result.email} (userId=${result.userId}, institutionId=${result.institutionId})`,
    );
  }
}

const isDirectExecution =
  typeof process.argv[1] === 'string' &&
  import.meta.url === pathToFileURL(process.argv[1]).href;

if (isDirectExecution) {
  main().catch((err) => {
    console.error('Failed to bootstrap TPO_ADMIN:', err);
    process.exit(1);
  });
}
