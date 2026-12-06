import crypto from 'node:crypto';
import { AdminCreateUserCommand } from '@aws-sdk/client-cognito-identity-provider';
import { createCognitoClient } from '../src/integrations/cognito/client.js';
import { createDynamoDbClients } from '../src/repositories/dynamodb-client.js';
import { normalizeEmail } from '../src/repositories/keys.js';
import { createUserWithAuditTransaction } from '../src/repositories/user-repository.js';
import { parseBackendEnv } from '../src/shared/config/env.js';

/**
 * Operator-only CLI script to provision the initial TPO_ADMIN account.
 * Usage (with AWS credentials configured):
 *   TPO_EMAIL=tpo@college.edu TPO_NAME="Placement Officer" TPO_INSTITUTION=inst_default npx tsx scripts/bootstrap-tpo-admin.ts
 */
async function main(): Promise<void> {
  const env = parseBackendEnv();
  if (!env.DYNAMODB_TABLE_NAME || !env.COGNITO_USER_POOL_ID) {
    throw new Error(
      'DYNAMODB_TABLE_NAME and COGNITO_USER_POOL_ID must be set in environment',
    );
  }

  const rawEmail = process.env.TPO_EMAIL;
  const fullName = process.env.TPO_NAME;
  const institutionId = process.env.TPO_INSTITUTION ?? 'inst_default';

  if (!rawEmail || !fullName) {
    throw new Error(
      'TPO_EMAIL and TPO_NAME environment variables are required',
    );
  }

  const email = normalizeEmail(rawEmail);
  const cognito = createCognitoClient(env.AWS_REGION);
  const { docClient } = createDynamoDbClients(env.AWS_REGION);

  const created = await cognito.send(
    new AdminCreateUserCommand({
      UserPoolId: env.COGNITO_USER_POOL_ID,
      Username: email,
      MessageAction: 'SUPPRESS',
      UserAttributes: [
        { Name: 'email', Value: email },
        { Name: 'email_verified', Value: 'true' },
        { Name: 'name', Value: fullName },
      ],
    }),
  );

  const sub = created.User?.Attributes?.find((a) => a.Name === 'sub')?.Value;
  if (!sub) {
    throw new Error('Cognito AdminCreateUser did not return user sub');
  }

  await createUserWithAuditTransaction(docClient, env.DYNAMODB_TABLE_NAME, {
    userId: sub,
    institutionId,
    email,
    fullName,
    role: 'TPO_ADMIN',
    accountStatus: 'ACTIVE',
    emailVerified: true,
    requestId: crypto.randomUUID(),
    action: 'TPO_ADMIN_BOOTSTRAPPED',
    nowIso: new Date().toISOString(),
  });

  console.log(
    `Bootstrapped TPO_ADMIN ${email} (userId=${sub}, institutionId=${institutionId})`,
  );
}

main().catch((err) => {
  console.error('Failed to bootstrap TPO_ADMIN:', err);
  process.exit(1);
});
