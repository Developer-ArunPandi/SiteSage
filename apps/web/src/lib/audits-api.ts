import type {
  AuditDashboardStatsDto,
  AuditDto,
  AuditStatus,
  PaginatedResponse,
} from '@sitesage/shared';
import { apiRequest } from './api-client';

export interface ListAuditsParams {
  page: number;
  limit: number;
  status?: AuditStatus;
  search?: string;
}

export function createAudit(url: string): Promise<{ audit: AuditDto }> {
  return apiRequest<{ audit: AuditDto }>('/audits', {
    method: 'POST',
    body: JSON.stringify({ url }),
  });
}

export function fetchAudits(params: ListAuditsParams): Promise<PaginatedResponse<AuditDto>> {
  const qs = new URLSearchParams();
  qs.set('page', String(params.page));
  qs.set('limit', String(params.limit));
  if (params.status) qs.set('status', params.status);
  if (params.search && params.search.trim().length > 0) qs.set('search', params.search.trim());
  return apiRequest<PaginatedResponse<AuditDto>>(`/audits?${qs.toString()}`, {
    method: 'GET',
  });
}

export function fetchAuditStats(): Promise<AuditDashboardStatsDto> {
  return apiRequest<AuditDashboardStatsDto>('/audits/stats', { method: 'GET' });
}

export function deleteAudit(auditId: string): Promise<{ deleted: true; id: string }> {
  return apiRequest<{ deleted: true; id: string }>(`/audits/${auditId}`, {
    method: 'DELETE',
  });
}

export function triggerAuditScan(auditId: string): Promise<{ audit: AuditDto }> {
  return apiRequest<{ audit: AuditDto }>(`/audits/${auditId}/scan`, {
    method: 'POST',
  });
}
