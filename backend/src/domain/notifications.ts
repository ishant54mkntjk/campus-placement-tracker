export const NOTIFICATION_EVENT_TYPES = [
  'DRIVE_PUBLISHED',
  'APPLICATION_SUBMITTED',
  'APPLICATION_STATUS_UPDATED',
  'INTERVIEW_SCHEDULED',
  'INTERVIEW_EVALUATED',
  'OFFER_ISSUED',
  'OFFER_RESPONDED',
  'ACCOUNT_STATUS_UPDATED',
] as const;

export type NotificationEventType = (typeof NOTIFICATION_EVENT_TYPES)[number];

export interface NotificationRecord {
  PK: string;
  SK: string;
  entityType: 'NOTIFICATION' | 'NOTIFICATION_UNREAD';
  institutionId: string;
  userId: string;
  notificationId: string;
  eventType?: NotificationEventType;
  title: string;
  message: string;
  entityKind?: string;
  entityId?: string;
  isRead?: boolean;
  readAt?: string;
  createdAt: string;
}

export interface WsConnectionRecord {
  PK: string;
  SK: string;
  GSI1PK: string;
  GSI1SK: string;
  entityType: 'WS_CONNECTION';
  connectionId: string;
  institutionId: string;
  userId: string;
  role: string;
  expiresAt: number;
  createdAt: string;
}

export interface AuditLogRecord {
  PK: string;
  SK: string;
  GSI1PK: string;
  GSI1SK: string;
  GSI2PK: string;
  GSI2SK: string;
  entityType: 'AUDIT';
  auditId: string;
  institutionId: string;
  targetEntityType: string;
  targetEntityId: string;
  actorId: string;
  action: string;
  requestId: string;
  summary: string;
  createdAt: string;
}
