import {
  AdminDisableUserCommand,
  AdminEnableUserCommand,
  AdminUserGlobalSignOutCommand,
  CognitoIdentityProviderClient,
} from '@aws-sdk/client-cognito-identity-provider';
import {
  DynamoDBDocumentClient,
  GetCommand,
  QueryCommand,
  TransactWriteCommand,
} from '@aws-sdk/lib-dynamodb';
import { mockClient } from 'aws-sdk-client-mock';
import { beforeEach, describe, expect, it } from 'vitest';
import type { AuthActor } from '../../../backend/src/middleware/auth-context.js';
import { UsersService } from '../../../backend/src/services/users-service.js';
import {
  ConflictError,
  ForbiddenError,
  NotFoundError,
  ValidationError,
} from '../../../backend/src/shared/errors/app-error.js';

const ddbMock = mockClient(DynamoDBDocumentClient);
const cognitoMock = mockClient(CognitoIdentityProviderClient);

const TABLE_NAME = 'CampusPlacementTable-test';
const USER_POOL_ID = 'ap-south-1_testpool';
const CURSOR_SECRET = 'test-cursor-hmac-secret-at-least-32-chars';

const tpoActor: AuthActor = {
  userId: 'usr_tpo_1',
  institutionId: 'inst_mit',
  role: 'TPO_ADMIN',
  accountStatus: 'ACTIVE',
  email: 'tpo@mit.edu',
};

const studentActor: AuthActor = {
  userId: 'usr_stu_1',
  institutionId: 'inst_mit',
  role: 'STUDENT',
  accountStatus: 'ACTIVE',
  email: 'asha@mit.edu',
};

describe('UsersService Phase 4 flows (mocked DynamoDB + Cognito)', () => {
  beforeEach(() => {
    ddbMock.reset();
    cognitoMock.reset();
  });

  it('lists institution users via GSI2 (role/status) and searches by name prefix via GSI1 with signed cursors', async () => {
    ddbMock
      .on(QueryCommand)
      .resolvesOnce({
        Items: [
          {
            userId: 'usr_rec_1',
            institutionId: 'inst_mit',
            email: 'hr@acme.com',
            fullName: 'Priya HR',
            role: 'RECRUITER',
            accountStatus: 'PENDING_APPROVAL',
            emailVerified: true,
          },
        ],
        LastEvaluatedKey: {
          PK: 'USER#usr_rec_1',
          SK: 'PROFILE',
          GSI2PK: 'INST#inst_mit#USERS',
          GSI2SK: 'ROLE#RECRUITER#STATUS#PENDING_APPROVAL#USER#usr_rec_1',
        },
      })
      .resolvesOnce({
        Items: [
          {
            userId: 'usr_stu_1',
            institutionId: 'inst_mit',
            email: 'asha@mit.edu',
            fullName: 'Asha Sharma',
            role: 'STUDENT',
            accountStatus: 'ACTIVE',
            emailVerified: true,
          },
        ],
      });

    const service = new UsersService({
      docClient: ddbMock as unknown as DynamoDBDocumentClient,
      cognitoClient: cognitoMock as unknown as CognitoIdentityProviderClient,
      tableName: TABLE_NAME,
      userPoolId: USER_POOL_ID,
      cursorSecret: CURSOR_SECRET,
    });

    const listRes = await service.listUsers(tpoActor, {
      role: 'RECRUITER',
      status: 'PENDING_APPROVAL',
      limit: '10',
    });

    expect(listRes.items).toHaveLength(1);
    expect(listRes.nextCursor).toMatch(/^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/);

    const gsi2Call = ddbMock.commandCalls(QueryCommand)[0]?.args[0].input;
    expect(gsi2Call?.IndexName).toBe('GSI2');
    expect(gsi2Call?.ExpressionAttributeValues?.[':pk']).toBe(
      'INST#inst_mit#USERS',
    );
    expect(gsi2Call?.ExpressionAttributeValues?.[':skPrefix']).toBe(
      'ROLE#RECRUITER#STATUS#PENDING_APPROVAL#',
    );

    // Search by name prefix -> GSI1
    const searchRes = await service.listUsers(tpoActor, { search: 'Asha' });
    expect(searchRes.items[0]?.fullName).toBe('Asha Sharma');
    const gsi1Call = ddbMock.commandCalls(QueryCommand)[1]?.args[0].input;
    expect(gsi1Call?.IndexName).toBe('GSI1');
    expect(gsi1Call?.ExpressionAttributeValues?.[':skPrefix']).toBe(
      'NAME#asha',
    );

    // Reject invalid filter combination (status without role, or search + role)
    await expect(
      service.listUsers(tpoActor, { status: 'ACTIVE' }),
    ).rejects.toBeInstanceOf(ValidationError);
    await expect(
      service.listUsers(tpoActor, { search: 'Asha', role: 'STUDENT' }),
    ).rejects.toBeInstanceOf(ValidationError);
  });

  it('updates safe own profile fields and rejects privilege-escalation fields', async () => {
    ddbMock.on(GetCommand).resolves({
      Item: {
        PK: 'USER#usr_stu_1',
        SK: 'PROFILE',
        userId: 'usr_stu_1',
        institutionId: 'inst_mit',
        email: 'asha@mit.edu',
        fullName: 'Asha',
        role: 'STUDENT',
        accountStatus: 'ACTIVE',
        emailVerified: true,
        version: 1,
      },
    });
    ddbMock.on(TransactWriteCommand).resolves({});

    const service = new UsersService({
      docClient: ddbMock as unknown as DynamoDBDocumentClient,
      cognitoClient: cognitoMock as unknown as CognitoIdentityProviderClient,
      tableName: TABLE_NAME,
      userPoolId: USER_POOL_ID,
      cursorSecret: CURSOR_SECRET,
    });

    const updated = await service.updateMyProfile(
      studentActor,
      {
        fullName: 'Asha Sharma',
        branch: 'CSE',
        cgpa: 9.1,
        graduationYear: 2027,
      },
      'req-prof-1',
    );

    expect(updated.user.fullName).toBe('Asha Sharma');
    expect(updated.user.branch).toBe('CSE');
    expect(updated.user.cgpa).toBe(9.1);
    expect(ddbMock.commandCalls(TransactWriteCommand)).toHaveLength(1);

    // Strict schema rejects role / accountStatus / institutionId escalation
    await expect(
      service.updateMyProfile(
        studentActor,
        { fullName: 'Asha', role: 'TPO_ADMIN' },
        'req-prof-bad',
      ),
    ).rejects.toBeInstanceOf(ValidationError);
  });

  it('approves pending recruiter and disables/re-enables user in DynamoDB + Cognito', async () => {
    const service = new UsersService({
      docClient: ddbMock as unknown as DynamoDBDocumentClient,
      cognitoClient: cognitoMock as unknown as CognitoIdentityProviderClient,
      tableName: TABLE_NAME,
      userPoolId: USER_POOL_ID,
      cursorSecret: CURSOR_SECRET,
    });

    ddbMock
      .on(GetCommand)
      .resolvesOnce({
        Item: {
          userId: 'usr_rec_1',
          institutionId: 'inst_mit',
          email: 'hr@acme.com',
          fullName: 'Priya HR',
          role: 'RECRUITER',
          accountStatus: 'PENDING_APPROVAL',
          emailVerified: true,
          version: 1,
        },
      })
      .resolvesOnce({
        Item: {
          userId: 'usr_rec_1',
          institutionId: 'inst_mit',
          email: 'hr@acme.com',
          fullName: 'Priya HR',
          role: 'RECRUITER',
          accountStatus: 'ACTIVE',
          emailVerified: true,
          version: 2,
        },
      })
      .resolvesOnce({ Item: undefined })
      .resolvesOnce({
        Item: {
          userId: 'usr_other',
          institutionId: 'inst_other',
          email: 'other@other.edu',
          fullName: 'Other',
          role: 'RECRUITER',
          accountStatus: 'PENDING_APPROVAL',
          emailVerified: true,
          version: 1,
        },
      });
    ddbMock.on(TransactWriteCommand).resolves({});
    cognitoMock.on(AdminEnableUserCommand).resolves({});
    cognitoMock.on(AdminDisableUserCommand).resolves({});
    cognitoMock.on(AdminUserGlobalSignOutCommand).resolves({});

    const approved = await service.updateUserStatus(
      tpoActor,
      'usr_rec_1',
      { accountStatus: 'ACTIVE', reason: 'Verified HR' },
      'req-app-1',
    );
    expect(approved.user.accountStatus).toBe('ACTIVE');
    expect(cognitoMock.commandCalls(AdminEnableUserCommand)).toHaveLength(1);

    // Disable active user -> Cognito AdminDisableUser + AdminUserGlobalSignOut
    const disabled = await service.updateUserStatus(
      tpoActor,
      'usr_rec_1',
      { accountStatus: 'DISABLED', reason: 'Policy violation' },
      'req-dis-1',
    );
    expect(disabled.user.accountStatus).toBe('DISABLED');
    expect(cognitoMock.commandCalls(AdminDisableUserCommand)).toHaveLength(1);
    expect(
      cognitoMock.commandCalls(AdminUserGlobalSignOutCommand),
    ).toHaveLength(1);

    // TPO_ADMIN cannot disable self
    await expect(
      service.updateUserStatus(
        tpoActor,
        'usr_tpo_1',
        { accountStatus: 'DISABLED' },
        'req-self',
      ),
    ).rejects.toBeInstanceOf(ConflictError);

    // Missing user -> 404
    await expect(
      service.updateUserStatus(
        tpoActor,
        'usr_missing',
        { accountStatus: 'ACTIVE' },
        'req-404',
      ),
    ).rejects.toBeInstanceOf(NotFoundError);

    // Cross-institution TPO -> 403
    await expect(
      service.updateUserStatus(
        tpoActor,
        'usr_other',
        { accountStatus: 'ACTIVE' },
        'req-cross',
      ),
    ).rejects.toBeInstanceOf(ForbiddenError);
  });
});
