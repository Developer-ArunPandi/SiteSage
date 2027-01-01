import {
  type AuditDashboardStatsDto,
  type AuditDto,
  type ListAuditsQuery,
  type PaginatedResponse,
  validateAndNormalizeTargetUrl,
} from '@sitesage/shared';
import mongoose from 'mongoose';
import { AppError } from '../../lib/errors.js';
import { escapeRegex } from '../../lib/regex.js';
import { assertOwnershipOrAdmin, type AuthenticatedActor } from '../../middleware/auth.js';
import { Audit, AuditFinding, type AuditDocument } from '../../models/index.js';

export function toAuditDto(audit: AuditDocument): AuditDto {
  return {
    id: audit._id.toString(),
    userId: audit.userId.toString(),
    targetUrl: audit.targetUrl,
    normalizedUrl: audit.normalizedUrl,
    hostname: audit.hostname,
    status: audit.status,
    scores: {
      overall: audit.scores.overall,
      performance: audit.scores.performance,
      seo: audit.scores.seo,
      accessibility: audit.scores.accessibility,
      responsive: audit.scores.responsive,
      technical: audit.scores.technical,
    },
    summary: {
      totalFindings: audit.summary.totalFindings,
      critical: audit.summary.critical,
      high: audit.summary.high,
      medium: audit.summary.medium,
      low: audit.summary.low,
      info: audit.summary.info,
    },
    scanMeta: {
      finalUrl: audit.scanMeta.finalUrl,
      httpStatus: audit.scanMeta.httpStatus,
      loadTimeMs: audit.scanMeta.loadTimeMs,
      pageTitle: audit.scanMeta.pageTitle,
      redirectCount: audit.scanMeta.redirectCount,
      viewportsTested: [...audit.scanMeta.viewportsTested],
    },
    errorMessage: audit.errorMessage,
    startedAt: audit.startedAt ? audit.startedAt.toISOString() : null,
    completedAt: audit.completedAt ? audit.completedAt.toISOString() : null,
    createdAt: audit.createdAt.toISOString(),
    updatedAt: audit.updatedAt.toISOString(),
  };
}

export async function createAuditSubmission(
  actor: AuthenticatedActor,
  rawUrl: string,
): Promise<AuditDto> {
  const check = validateAndNormalizeTargetUrl(rawUrl);
  if (!check.valid || !check.normalized) {
    throw AppError.badRequest(check.message, undefined, 'VALIDATION_ERROR');
  }

  // Always assign owner userId, status ('queued'), and null scores server-side.
  const audit = await Audit.create({
    userId: new mongoose.Types.ObjectId(actor.id),
    targetUrl: check.normalized.targetUrl,
    normalizedUrl: check.normalized.normalizedUrl,
    hostname: check.normalized.hostname,
    status: 'queued',
  });

  return toAuditDto(audit);
}

export async function listUserAudits(
  actor: AuthenticatedActor,
  query: ListAuditsQuery,
): Promise<PaginatedResponse<AuditDto>> {
  const filter: Record<string, unknown> = {
    userId: new mongoose.Types.ObjectId(actor.id),
  };

  if (query.status) {
    filter.status = query.status;
  }

  if (query.search && query.search.length > 0) {
    const pattern = new RegExp(escapeRegex(query.search), 'i');
    filter.$or = [{ hostname: pattern }, { normalizedUrl: pattern }];
  }

  const skip = (query.page - 1) * query.limit;
  const [audits, total] = await Promise.all([
    Audit.find(filter).sort({ createdAt: -1 }).skip(skip).limit(query.limit),
    Audit.countDocuments(filter),
  ]);

  return {
    items: audits.map(toAuditDto),
    pagination: {
      page: query.page,
      limit: query.limit,
      total,
      totalPages: total === 0 ? 0 : Math.ceil(total / query.limit),
    },
  };
}

export async function getUserAuditStats(
  actor: AuthenticatedActor,
): Promise<AuditDashboardStatsDto> {
  const [result] = await Audit.aggregate<{
    totalAudits: number;
    queued: number;
    running: number;
    completed: number;
    failed: number;
    averageOverallScore: number | null;
  }>([
    { $match: { userId: new mongoose.Types.ObjectId(actor.id) } },
    {
      $group: {
        _id: null,
        totalAudits: { $sum: 1 },
        queued: { $sum: { $cond: [{ $eq: ['$status', 'queued'] }, 1, 0] } },
        running: { $sum: { $cond: [{ $eq: ['$status', 'running'] }, 1, 0] } },
        completed: { $sum: { $cond: [{ $eq: ['$status', 'completed'] }, 1, 0] } },
        failed: { $sum: { $cond: [{ $eq: ['$status', 'failed'] }, 1, 0] } },
        averageOverallScore: {
          $avg: {
            $cond: [
              { $and: [{ $eq: ['$status', 'completed'] }, { $ne: ['$scores.overall', null] }] },
              '$scores.overall',
              null,
            ],
          },
        },
      },
    },
  ]);

  if (!result) {
    return {
      totalAudits: 0,
      queued: 0,
      running: 0,
      completed: 0,
      failed: 0,
      averageOverallScore: null,
    };
  }

  return {
    totalAudits: result.totalAudits,
    queued: result.queued,
    running: result.running,
    completed: result.completed,
    failed: result.failed,
    averageOverallScore:
      typeof result.averageOverallScore === 'number'
        ? Math.round(result.averageOverallScore * 10) / 10
        : null,
  };
}

export async function getAuditByIdForActor(
  actor: AuthenticatedActor,
  auditId: string,
): Promise<AuditDto> {
  const audit = await Audit.findById(auditId);
  if (!audit) {
    throw AppError.notFound('Audit not found.');
  }

  assertOwnershipOrAdmin(audit.userId.toString(), actor);
  return toAuditDto(audit);
}

export async function deleteAuditByIdForActor(
  actor: AuthenticatedActor,
  auditId: string,
): Promise<{ deleted: true; id: string }> {
  const audit = await Audit.findById(auditId);
  if (!audit) {
    throw AppError.notFound('Audit not found.');
  }

  assertOwnershipOrAdmin(audit.userId.toString(), actor);

  await Promise.all([
    AuditFinding.deleteMany({ auditId: audit._id }),
    Audit.deleteOne({ _id: audit._id }),
  ]);

  return { deleted: true, id: audit._id.toString() };
}
