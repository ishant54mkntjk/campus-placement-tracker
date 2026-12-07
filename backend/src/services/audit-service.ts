import type { DynamoDBDocumentClient } from '@aws-sdk/lib-dynamodb';
import type { AuditLogRecord } from '../domain/notifications.js';
import { requireRole, type AuthActor } from '../middleware/auth-context.js';
import { listAuditLogs } from '../repositories/audit-repository.js';
import { ValidationError } from '../shared/errors/app-error.js';
import { redactValue } from '../shared/logger/logger.js';
import { listAuditQuerySchema } from '../validators/notifications.js';

export interface AuditServiceDeps {
  docClient: DynamoDBDocumentClient;
  tableName: string;
  cursorSecret: string;
}

export interface PublicAuditSummary {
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

function sanitizeSummaryText(summary: string): string {
  return summary
    .replace(/Bearer\s+[A-Za-z0-9._-]+/gi, 'Bearer [REDACTED]')
    .replace(/(token|secret|password|otp)\s*[:=]\s*\S+/gi, '$1=[REDACTED]');
}

function toSafeAuditSummary(record: AuditLogRecord): PublicAuditSummary {
  const clean = redactValue({
    auditId: record.auditId,
    institutionId: record.institutionId,
    targetEntityType: record.targetEntityType,
    targetEntityId: record.targetEntityId,
    actorId: record.actorId,
    action: record.action,
    requestId: record.requestId,
    summary: sanitizeSummaryText(record.summary ?? ''),
    createdAt: record.createdAt,
  }) as PublicAuditSummary;
  return clean;
}

export class AuditService {
  private readonly deps: AuditServiceDeps;

  constructor(deps: AuditServiceDeps) {
    this.deps = deps;
  }

  public async listInstitutionAudit(actor: AuthActor, rawQuery: unknown) {
    requireRole(actor, ['TPO_ADMIN']);
    const parsed = listAuditQuerySchema.safeParse(rawQuery ?? {});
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

    const q = parsed.data;
    const res = await listAuditLogs(this.deps.docClient, this.deps.tableName, {
      institutionId: actor.institutionId,
      entityType: q.entityType,
      entityId: q.entityId,
      actorId: q.actorId,
      dateFrom: q.dateFrom,
      dateTo: q.dateTo,
      limit: q.limit,
      cursor: q.cursor,
      cursorSecret: this.deps.cursorSecret,
    });

    return {
      items: res.items.map(toSafeAuditSummary),
      ...(res.nextCursor ? { nextCursor: res.nextCursor } : {}),
    };
  }
}
