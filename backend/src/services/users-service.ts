import {
  AdminDisableUserCommand,
  AdminEnableUserCommand,
  AdminUserGlobalSignOutCommand,
  type CognitoIdentityProviderClient,
} from '@aws-sdk/client-cognito-identity-provider';
import type { SESClient } from '@aws-sdk/client-ses';
import type { DynamoDBDocumentClient } from '@aws-sdk/lib-dynamodb';
import type { ZodType } from 'zod';
import {
  requireInstitutionScope,
  requireRole,
  requireSelfOrTpoAdmin,
  type AuthActor,
} from '../middleware/auth-context.js';
import {
  getUserById,
  listUsersByInstitution,
  updateOwnProfileWithAudit,
  updateUserAccountStatusWithAudit,
  type ExtendedUserProfileRecord,
} from '../repositories/user-repository.js';
import {
  ConflictError,
  NotFoundError,
  ValidationError,
} from '../shared/errors/app-error.js';
import { sendIdempotentTransactionalEmail } from './email-notifications.js';
import { dispatchEventNotification } from './notifications-service.js';
import {
  listUsersQuerySchema,
  updateMyProfileSchema,
  updateUserStatusSchema,
} from '../validators/users.js';

export interface UsersServiceDeps {
  docClient: DynamoDBDocumentClient;
  cognitoClient: CognitoIdentityProviderClient;
  tableName: string;
  userPoolId: string;
  cursorSecret: string;
  sesClient?: SESClient;
  sesFromEmail?: string;
}

export interface PublicUserSummary {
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
  enrollmentNumber?: string;
  companyName?: string;
  createdAt: string;
  updatedAt: string;
}

function toUserSummary(record: ExtendedUserProfileRecord): PublicUserSummary {
  return {
    userId: record.userId,
    institutionId: record.institutionId,
    email: record.email,
    fullName: record.fullName,
    role: record.role,
    accountStatus: record.accountStatus,
    emailVerified: record.emailVerified ?? true,
    ...(record.branch !== undefined ? { branch: record.branch } : {}),
    ...(record.cgpa !== undefined ? { cgpa: record.cgpa } : {}),
    ...(record.graduationYear !== undefined
      ? { graduationYear: record.graduationYear }
      : {}),
    ...(record.enrollmentNumber !== undefined
      ? { enrollmentNumber: record.enrollmentNumber }
      : {}),
    ...(record.companyName !== undefined
      ? { companyName: record.companyName }
      : {}),
    createdAt: record.createdAt,
    updatedAt: record.updatedAt,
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

export class UsersService {
  private readonly deps: UsersServiceDeps;

  constructor(deps: UsersServiceDeps) {
    this.deps = deps;
  }

  public async listUsers(actor: AuthActor, rawQuery: unknown) {
    requireRole(actor, ['TPO_ADMIN']);
    const query = parseInput(listUsersQuerySchema, rawQuery ?? {});

    const res = await listUsersByInstitution(
      this.deps.docClient,
      this.deps.tableName,
      {
        institutionId: actor.institutionId,
        role: query.role,
        status: query.status,
        search: query.search,
        limit: query.limit,
        cursor: query.cursor,
        cursorSecret: this.deps.cursorSecret,
      },
    );

    return {
      items: res.items.map(toUserSummary),
      ...(res.nextCursor ? { nextCursor: res.nextCursor } : {}),
    };
  }

  public async getUserProfile(actor: AuthActor, targetUserId: string) {
    const target = await getUserById(
      this.deps.docClient,
      this.deps.tableName,
      targetUserId,
    );
    if (!target) {
      throw new NotFoundError('User profile not found');
    }

    requireSelfOrTpoAdmin(actor, target.userId, target.institutionId);
    return { user: toUserSummary(target) };
  }

  public async updateMyProfile(
    actor: AuthActor,
    rawBody: unknown,
    requestId: string,
  ) {
    const updates = parseInput(updateMyProfileSchema, rawBody);
    const existing = await getUserById(
      this.deps.docClient,
      this.deps.tableName,
      actor.userId,
    );
    if (!existing) {
      throw new NotFoundError('User profile not found');
    }

    const updated = await updateOwnProfileWithAudit(
      this.deps.docClient,
      this.deps.tableName,
      {
        existing,
        updates,
        requestId,
        nowIso: new Date().toISOString(),
      },
    );

    return { user: toUserSummary(updated) };
  }

  public async updateUserStatus(
    actor: AuthActor,
    targetUserId: string,
    rawBody: unknown,
    requestId: string,
  ) {
    requireRole(actor, ['TPO_ADMIN']);
    const input = parseInput(updateUserStatusSchema, rawBody);

    if (actor.userId === targetUserId) {
      throw new ConflictError(
        'TPO_ADMIN cannot modify their own account status',
      );
    }

    const target = await getUserById(
      this.deps.docClient,
      this.deps.tableName,
      targetUserId,
    );
    if (!target) {
      throw new NotFoundError('Target user not found');
    }

    requireInstitutionScope(actor, target.institutionId);

    const updated = await updateUserAccountStatusWithAudit(
      this.deps.docClient,
      this.deps.tableName,
      {
        target,
        actorId: actor.userId,
        toStatus: input.accountStatus,
        reason: input.reason,
        requestId,
        nowIso: new Date().toISOString(),
      },
    );

    if (input.accountStatus === 'DISABLED') {
      await this.deps.cognitoClient.send(
        new AdminDisableUserCommand({
          UserPoolId: this.deps.userPoolId,
          Username: target.email,
        }),
      );
      await this.deps.cognitoClient.send(
        new AdminUserGlobalSignOutCommand({
          UserPoolId: this.deps.userPoolId,
          Username: target.email,
        }),
      );
    } else {
      await this.deps.cognitoClient.send(
        new AdminEnableUserCommand({
          UserPoolId: this.deps.userPoolId,
          Username: target.email,
        }),
      );
    }

    await dispatchEventNotification(this.deps.docClient, this.deps.tableName, {
      institutionId: updated.institutionId,
      userIds: [updated.userId],
      eventType: 'ACCOUNT_STATUS_UPDATED',
      title: `Account ${updated.accountStatus}`,
      message: `Your account status has been updated to ${updated.accountStatus}.`,
      entityKind: 'USER',
      entityId: updated.userId,
    });

    await sendIdempotentTransactionalEmail({
      docClient: this.deps.docClient,
      sesClient: this.deps.sesClient,
      tableName: this.deps.tableName,
      fromEmail: this.deps.sesFromEmail,
      recipientUserId: updated.userId,
      recipientEmail: updated.email,
      recipientName: updated.fullName,
      idempotencyKey: `acct-status-${updated.userId}-v${updated.version}`,
      eventType: 'ACCOUNT_STATUS_UPDATED',
      title: `Account ${updated.accountStatus}`,
      message: `Your Campus Placement Tracker account status is now ${updated.accountStatus}.`,
    });

    return { user: toUserSummary(updated) };
  }
}
