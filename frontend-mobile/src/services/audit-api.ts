import { callAuthedMobileApi } from './api-client';

export interface MobileAuditLogItem {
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

export function fetchMobileAuditLogs(params?: {
  entityType?: string;
  entityId?: string;
  actorId?: string;
  cursor?: string;
  limit?: number;
}) {
  const qs = new URLSearchParams();
  if (params?.entityType) qs.set('entityType', params.entityType);
  if (params?.entityId) qs.set('entityId', params.entityId);
  if (params?.actorId) qs.set('actorId', params.actorId);
  if (params?.cursor) qs.set('cursor', params.cursor);
  if (params?.limit) qs.set('limit', String(params.limit));

  const query = qs.toString();
  return callAuthedMobileApi<{
    items: MobileAuditLogItem[];
    nextCursor?: string;
  }>(`/v1/audit${query ? `?${query}` : ''}`, { method: 'GET' });
}
