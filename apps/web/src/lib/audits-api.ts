import type {
  AuditCategory,
  AuditDashboardStatsDto,
  AuditDto,
  AuditFindingDto,
  AuditStatus,
  FindingSeverity,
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

export interface ListFindingsParams {
  page?: number;
  limit?: number;
  category?: AuditCategory;
  severity?: FindingSeverity;
}

export function fetchAuditFindings(
  auditId: string,
  params: ListFindingsParams = {},
): Promise<PaginatedResponse<AuditFindingDto>> {
  const qs = new URLSearchParams();
  if (params.page) qs.set('page', String(params.page));
  if (params.limit) qs.set('limit', String(params.limit));
  if (params.category) qs.set('category', params.category);
  if (params.severity) qs.set('severity', params.severity);
  const query = qs.toString();
  return apiRequest<PaginatedResponse<AuditFindingDto>>(
    `/audits/${auditId}/findings${query ? `?${query}` : ''}`,
    { method: 'GET' },
  );
}
