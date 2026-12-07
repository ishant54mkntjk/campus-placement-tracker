import crypto from 'node:crypto';
import type { DynamoDBDocumentClient } from '@aws-sdk/lib-dynamodb';
import type { ZodType } from 'zod';
import type { NotificationEventType } from '../domain/notifications.js';
import type { AuthActor } from '../middleware/auth-context.js';
import {
  createNotificationsBatch,
  getNotificationByKey,
  getUnreadNotificationCount,
  listNotificationsByUser,
  markAllNotificationsAsRead,
  markNotificationAsRead,
} from '../repositories/notification-repository.js';
import { listUsersByInstitution } from '../repositories/user-repository.js';
import {
  createWebSocketManagementClient,
  deliverRealtimeNotificationHint,
} from './realtime-service.js';
import { NotFoundError, ValidationError } from '../shared/errors/app-error.js';
import {
  listNotificationsQuerySchema,
  markNotificationReadBodySchema,
} from '../validators/notifications.js';

export interface NotificationsServiceDeps {
  docClient: DynamoDBDocumentClient;
  tableName: string;
  cursorSecret: string;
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

export class NotificationsService {
  private readonly deps: NotificationsServiceDeps;

  constructor(deps: NotificationsServiceDeps) {
    this.deps = deps;
  }

  public async listNotifications(actor: AuthActor, rawQuery: unknown) {
    const query = parseInput(listNotificationsQuerySchema, rawQuery ?? {});

    const [page, unreadCount] = await Promise.all([
      listNotificationsByUser(this.deps.docClient, this.deps.tableName, {
        institutionId: actor.institutionId,
        userId: actor.userId,
        unreadOnly: query.unreadOnly,
        limit: query.limit,
        cursor: query.cursor,
        cursorSecret: this.deps.cursorSecret,
      }),
      getUnreadNotificationCount(
        this.deps.docClient,
        this.deps.tableName,
        actor.institutionId,
        actor.userId,
      ),
    ]);

    return {
      items: page.items,
      unreadCount,
      ...(page.nextCursor ? { nextCursor: page.nextCursor } : {}),
    };
  }

  public async getUnreadCount(actor: AuthActor) {
    const unreadCount = await getUnreadNotificationCount(
      this.deps.docClient,
      this.deps.tableName,
      actor.institutionId,
      actor.userId,
    );
    return { unreadCount };
  }

  public async markRead(
    actor: AuthActor,
    notificationId: string,
    rawBody: unknown,
  ) {
    const input = parseInput(markNotificationReadBodySchema, rawBody);

    const existing = await getNotificationByKey(
      this.deps.docClient,
      this.deps.tableName,
      actor.institutionId,
      actor.userId,
      input.createdAt,
      notificationId,
    );
    if (!existing) {
      throw new NotFoundError('Notification not found');
    }

    const readAtIso = existing.readAt ?? new Date().toISOString();
    if (!existing.isRead) {
      await markNotificationAsRead(this.deps.docClient, this.deps.tableName, {
        institutionId: actor.institutionId,
        userId: actor.userId,
        notificationId,
        createdAtIso: input.createdAt,
        readAtIso,
      });
    }

    const unreadCount = await getUnreadNotificationCount(
      this.deps.docClient,
      this.deps.tableName,
      actor.institutionId,
      actor.userId,
    );

    return {
      notification: {
        ...existing,
        isRead: true,
        readAt: readAtIso,
      },
      unreadCount,
    };
  }

  public async markAllRead(actor: AuthActor) {
    const clearedCount = await markAllNotificationsAsRead(
      this.deps.docClient,
      this.deps.tableName,
      {
        institutionId: actor.institutionId,
        userId: actor.userId,
        readAtIso: new Date().toISOString(),
      },
    );
    return { clearedCount, unreadCount: 0 };
  }
}

export async function dispatchEventNotification(
  docClient: DynamoDBDocumentClient,
  tableName: string,
  input: {
    institutionId: string;
    userIds: string[];
    eventType: NotificationEventType;
    title: string;
    message: string;
    entityKind?: string;
    entityId?: string;
    nowIso?: string;
  },
) {
  const uniqueUsers = [...new Set(input.userIds)].filter(Boolean);
  if (uniqueUsers.length === 0) return [];
  const createdAtIso = input.nowIso ?? new Date().toISOString();

  const created = await createNotificationsBatch(
    docClient,
    tableName,
    uniqueUsers.map((userId) => ({
      institutionId: input.institutionId,
      userId,
      notificationId: crypto.randomUUID(),
      eventType: input.eventType,
      title: input.title,
      message: input.message,
      entityKind: input.entityKind,
      entityId: input.entityId,
      createdAtIso,
    })),
  );

  const wsEndpoint = process.env.WEBSOCKET_MANAGEMENT_ENDPOINT?.trim();
  if (wsEndpoint) {
    try {
      await deliverRealtimeNotificationHint({
        docClient,
        tableName,
        apigwClient: createWebSocketManagementClient(wsEndpoint),
        institutionId: input.institutionId,
        userIds: uniqueUsers,
        eventType: input.eventType,
        entityKind: input.entityKind,
        entityId: input.entityId,
      });
    } catch {
      // Real-time hint delivery is best-effort; persistent DynamoDB notification is source of truth.
    }
  }

  return created;
}

export async function notifyActiveStudentsOfPublishedDrive(
  docClient: DynamoDBDocumentClient,
  tableName: string,
  cursorSecret: string,
  drive: {
    institutionId: string;
    driveId: string;
    title: string;
    companyName: string;
  },
) {
  const studentIds: string[] = [];
  let cursor: string | undefined;

  for (let page = 0; page < 10; page += 1) {
    const res = await listUsersByInstitution(docClient, tableName, {
      institutionId: drive.institutionId,
      role: 'STUDENT',
      status: 'ACTIVE',
      limit: 50,
      cursor,
      cursorSecret,
    });
    for (const stu of res.items) {
      studentIds.push(stu.userId);
    }
    if (!res.nextCursor) break;
    cursor = res.nextCursor;
  }

  return dispatchEventNotification(docClient, tableName, {
    institutionId: drive.institutionId,
    userIds: studentIds,
    eventType: 'DRIVE_PUBLISHED',
    title: 'New Placement Drive Published',
    message: `${drive.title} by ${drive.companyName} is now OPEN for applications.`,
    entityKind: 'DRIVE',
    entityId: drive.driveId,
  });
}
