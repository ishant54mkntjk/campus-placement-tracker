import { ApiClientError } from '@/features/auth/api';

export interface AuditLogItem {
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

export async function fetchAuditLogs(params?: {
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
  const res = await fetch(`/api/proxy/v1/audit${query ? `?${query}` : ''}`, {
    method: 'GET',
    credentials: 'same-origin',
    cache: 'no-store',
  });

  const json = (await res.json()) as Record<string, unknown>;
  if (!res.ok) {
    throw new ApiClientError(
      res.status,
      typeof json.code === 'string' ? json.code : 'REQUEST_FAILED',
      typeof json.message === 'string' ? json.message : 'Request failed',
    );
  }
  return json as { items: AuditLogItem[]; nextCursor?: string };
}
