import { describe, expect, it, vi } from 'vitest';
import {
  AdminCreateUserCommand,
  AdminDeleteUserCommand,
  AdminGetUserCommand,
  AdminSetUserPasswordCommand,
} from '@aws-sdk/client-cognito-identity-provider';
import {
  GetCommand,
  TransactWriteCommand,
  type DynamoDBDocumentClient,
} from '@aws-sdk/lib-dynamodb';
import {
  bootstrapTpoAdmin,
  validateBootstrapConfig,
} from '../../../backend/scripts/bootstrap-tpo-admin';

function makeUserNotFoundError(): Error {
  const err = new Error('User does not exist.');
  err.name = 'UserNotFoundException';
  return err;
}

describe('bootstrap-tpo-admin script', () => {
  const validEnv = {
    AWS_REGION: 'ap-south-1',
    DYNAMODB_TABLE_NAME: 'CampusPlacementTable',
    COGNITO_USER_POOL_ID: 'ap-south-1_Pool123',
    TPO_EMAIL: '  TPO@MIT.EDU ',
    TPO_NAME: 'Placement Officer',
    TPO_INSTITUTION: 'inst_mit',
  };

  it('validates required env vars, normalizes email, and rejects missing/blank/default-less institution', () => {
    const config = validateBootstrapConfig(validEnv);
    expect(config.email).toBe('tpo@mit.edu');
    expect(config.institutionId).toBe('inst_mit');

    expect(() =>
      validateBootstrapConfig({ ...validEnv, TPO_INSTITUTION: undefined }),
    ).toThrow(/institutionId/);

    expect(() =>
      validateBootstrapConfig({ ...validEnv, TPO_NAME: '   ' }),
    ).toThrow(/fullName/);

    expect(() =>
      validateBootstrapConfig({ ...validEnv, TPO_EMAIL: 'not-an-email' }),
    ).toThrow(/email/);

    expect(() =>
      validateBootstrapConfig({ ...validEnv, DYNAMODB_TABLE_NAME: '' }),
    ).toThrow(/tableName/);

    expect(() =>
      validateBootstrapConfig({ ...validEnv, COGNITO_USER_POOL_ID: '' }),
    ).toThrow(/userPoolId/);
  });

  it('bootstraps a new TPO_ADMIN safely with MessageAction SUPPRESS and DynamoDB transaction', async () => {
    const config = validateBootstrapConfig(validEnv);
    const cognitoSend = vi
      .fn()
      .mockRejectedValueOnce(makeUserNotFoundError())
      .mockResolvedValueOnce({
        User: {
          Attributes: [{ Name: 'sub', Value: 'sub_tpo_1' }],
        },
      });
    const dynamoSend = vi
      .fn()
      .mockResolvedValueOnce({ Item: undefined }) // EMAIL_LOCK check
      .mockResolvedValueOnce({}); // TransactWriteCommand

    const result = await bootstrapTpoAdmin({
      config,
      cognito: { send: cognitoSend },
      docClient: { send: dynamoSend } as unknown as DynamoDBDocumentClient,
    });

    expect(result).toEqual({
      status: 'BOOTSTRAPPED',
      userId: 'sub_tpo_1',
      email: 'tpo@mit.edu',
      institutionId: 'inst_mit',
    });
    expect(cognitoSend).toHaveBeenCalledTimes(2);
    expect(cognitoSend.mock.calls[0]?.[0]).toBeInstanceOf(AdminGetUserCommand);
    const createCmd = cognitoSend.mock.calls[1]?.[0] as AdminCreateUserCommand;
    expect(createCmd).toBeInstanceOf(AdminCreateUserCommand);
    expect(createCmd.input.MessageAction).toBe('SUPPRESS');
    expect(dynamoSend.mock.calls[1]?.[0]).toBeInstanceOf(TransactWriteCommand);
  });

  it('transitions FORCE_CHANGE_PASSWORD Cognito user to CONFIRMED via AdminSetUserPasswordCommand', async () => {
    const config = validateBootstrapConfig(validEnv);
    const cognitoSend = vi
      .fn()
      .mockRejectedValueOnce(makeUserNotFoundError())
      .mockResolvedValueOnce({
        User: {
          UserStatus: 'FORCE_CHANGE_PASSWORD',
          Attributes: [{ Name: 'sub', Value: 'sub_tpo_2' }],
        },
      })
      .mockResolvedValueOnce({});
    const dynamoSend = vi
      .fn()
      .mockResolvedValueOnce({ Item: undefined })
      .mockResolvedValueOnce({});

    const result = await bootstrapTpoAdmin({
      config,
      cognito: { send: cognitoSend },
      docClient: { send: dynamoSend } as unknown as DynamoDBDocumentClient,
    });

    expect(result.status).toBe('BOOTSTRAPPED');
    expect(cognitoSend).toHaveBeenCalledTimes(3);
    const setPwdCmd = cognitoSend.mock
      .calls[2]?.[0] as AdminSetUserPasswordCommand;
    expect(setPwdCmd).toBeInstanceOf(AdminSetUserPasswordCommand);
    expect(setPwdCmd.input.Permanent).toBe(true);
  });

  it('returns ALREADY_PROVISIONED on retry when matching Cognito and DynamoDB TPO_ADMIN exist', async () => {
    const config = validateBootstrapConfig(validEnv);
    const cognitoSend = vi.fn().mockResolvedValueOnce({
      UserAttributes: [
        { Name: 'sub', Value: 'sub_tpo_1' },
        { Name: 'email', Value: 'tpo@mit.edu' },
      ],
    });
    const dynamoSend = vi.fn(async (cmd: unknown) => {
      if (cmd instanceof GetCommand) {
        const key = cmd.input.Key as { PK: string; SK: string };
        if (key.PK.startsWith('EMAIL_LOCK#')) {
          return { Item: { userId: 'sub_tpo_1' } };
        }
        return {
          Item: {
            userId: 'sub_tpo_1',
            email: 'tpo@mit.edu',
            role: 'TPO_ADMIN',
            institutionId: 'inst_mit',
            accountStatus: 'ACTIVE',
          },
        };
      }
      throw new Error('Unexpected write command on idempotent retry');
    });

    const result = await bootstrapTpoAdmin({
      config,
      cognito: { send: cognitoSend },
      docClient: { send: dynamoSend } as unknown as DynamoDBDocumentClient,
    });

    expect(result).toEqual({
      status: 'ALREADY_PROVISIONED',
      userId: 'sub_tpo_1',
      email: 'tpo@mit.edu',
      institutionId: 'inst_mit',
    });
    expect(cognitoSend).toHaveBeenCalledTimes(1);
  });

  it('refuses to adopt or delete a pre-existing Cognito user when DynamoDB profile is missing', async () => {
    const config = validateBootstrapConfig(validEnv);
    const cognitoSend = vi.fn().mockResolvedValueOnce({
      UserAttributes: [{ Name: 'sub', Value: 'sub_existing' }],
    });
    const dynamoSend = vi.fn().mockResolvedValue({ Item: undefined });

    await expect(
      bootstrapTpoAdmin({
        config,
        cognito: { send: cognitoSend },
        docClient: { send: dynamoSend } as unknown as DynamoDBDocumentClient,
      }),
    ).rejects.toThrow(/Cognito user already exists/);

    expect(cognitoSend).toHaveBeenCalledTimes(1);
  });

  it('rolls back newly created Cognito user via AdminDeleteUser if DynamoDB transaction fails', async () => {
    const config = validateBootstrapConfig(validEnv);
    const cognitoSend = vi
      .fn()
      .mockRejectedValueOnce(makeUserNotFoundError())
      .mockResolvedValueOnce({
        User: { Attributes: [{ Name: 'sub', Value: 'sub_new' }] },
      })
      .mockResolvedValueOnce({}); // AdminDeleteUserCommand
    const dynamoSend = vi
      .fn()
      .mockResolvedValueOnce({ Item: undefined })
      .mockRejectedValueOnce(
        new Error('DynamoDB TransactionCanceledException'),
      );

    await expect(
      bootstrapTpoAdmin({
        config,
        cognito: { send: cognitoSend },
        docClient: { send: dynamoSend } as unknown as DynamoDBDocumentClient,
      }),
    ).rejects.toThrow(
      /DynamoDB TPO_ADMIN transaction failed.*Rolled back newly created Cognito user/,
    );

    expect(cognitoSend).toHaveBeenCalledTimes(3);
    expect(cognitoSend.mock.calls[2]?.[0]).toBeInstanceOf(
      AdminDeleteUserCommand,
    );
  });

  it('preserves and reports original transaction error when compensating AdminDeleteUser cleanup fails', async () => {
    const config = validateBootstrapConfig(validEnv);
    const cognitoSend = vi
      .fn()
      .mockRejectedValueOnce(makeUserNotFoundError())
      .mockResolvedValueOnce({
        User: { Attributes: [{ Name: 'sub', Value: 'sub_new' }] },
      })
      .mockRejectedValueOnce(new Error('Cognito cleanup network timeout'));
    const txErr = new Error('Original DynamoDB write error');
    const dynamoSend = vi
      .fn()
      .mockResolvedValueOnce({ Item: undefined })
      .mockRejectedValueOnce(txErr);

    let caughtError: unknown;
    try {
      await bootstrapTpoAdmin({
        config,
        cognito: { send: cognitoSend },
        docClient: { send: dynamoSend } as unknown as DynamoDBDocumentClient,
      });
    } catch (err) {
      caughtError = err;
    }

    expect(caughtError).toBeInstanceOf(Error);
    expect((caughtError as Error).message).toMatch(
      /Original DynamoDB write error.*Cognito cleanup network timeout/,
    );
    expect((caughtError as Error).cause).toBe(txErr);
  });

  it('rejects existing account role mismatch and cross-institution provisioning', async () => {
    const config = validateBootstrapConfig(validEnv);
    const cognitoSend = vi.fn().mockResolvedValue({
      UserAttributes: [
        { Name: 'sub', Value: 'sub_stu_1' },
        { Name: 'email', Value: 'tpo@mit.edu' },
      ],
    });

    // Role mismatch (STUDENT instead of TPO_ADMIN)
    const dynamoRoleMismatch = vi.fn(async (cmd: unknown) => {
      if (cmd instanceof GetCommand) {
        const key = cmd.input.Key as { PK: string };
        if (key.PK.startsWith('EMAIL_LOCK#')) {
          return { Item: { userId: 'sub_stu_1' } };
        }
        return {
          Item: {
            userId: 'sub_stu_1',
            email: 'tpo@mit.edu',
            role: 'STUDENT',
            institutionId: 'inst_mit',
            accountStatus: 'ACTIVE',
          },
        };
      }
      throw new Error('Unexpected write');
    });

    await expect(
      bootstrapTpoAdmin({
        config,
        cognito: { send: cognitoSend },
        docClient: {
          send: dynamoRoleMismatch,
        } as unknown as DynamoDBDocumentClient,
      }),
    ).rejects.toThrow(/role STUDENT, expected TPO_ADMIN/);

    // Institution isolation mismatch (existing TPO_ADMIN belongs to inst_other)
    const dynamoInstMismatch = vi.fn(async (cmd: unknown) => {
      if (cmd instanceof GetCommand) {
        const key = cmd.input.Key as { PK: string };
        if (key.PK.startsWith('EMAIL_LOCK#')) {
          return { Item: { userId: 'sub_stu_1' } };
        }
        return {
          Item: {
            userId: 'sub_stu_1',
            email: 'tpo@mit.edu',
            role: 'TPO_ADMIN',
            institutionId: 'inst_other',
            accountStatus: 'ACTIVE',
          },
        };
      }
      throw new Error('Unexpected write');
    });

    await expect(
      bootstrapTpoAdmin({
        config,
        cognito: { send: cognitoSend },
        docClient: {
          send: dynamoInstMismatch,
        } as unknown as DynamoDBDocumentClient,
      }),
    ).rejects.toThrow(/Institution mismatch.*inst_other/);
  });
});
