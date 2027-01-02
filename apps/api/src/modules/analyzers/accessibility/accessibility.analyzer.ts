import type { AccessibilityMetricsDto, FindingSeverity } from '@sitesage/shared';
import type { FindingSource, IFindingEvidence } from '../../../models/index.js';

export type AxeImpact = 'critical' | 'serious' | 'moderate' | 'minor' | null | undefined;

export interface AxeNodePayload {
  html?: string;
  target?: unknown[];
  failureSummary?: string;
}

export interface AxeViolationPayload {
  id: string;
  impact?: AxeImpact;
  tags?: string[];
  description: string;
  help: string;
  helpUrl?: string;
  totalNodeCount?: number;
  nodes: AxeNodePayload[];
}

export interface AxeScanPayload {
  violations: AxeViolationPayload[];
  passCount: number;
  incompleteCount: number;
  inapplicableCount: number;
}

export interface AccessibilityFindingInput {
  category: 'accessibility';
  severity: FindingSeverity;
  ruleId: string;
  title: string;
  description: string;
  impact: string;
  recommendation: string;
  source: FindingSource;
  evidence: IFindingEvidence;
}

export interface AccessibilityAnalysisResult {
  score: number | null;
  metrics: AccessibilityMetricsDto;
  findings: AccessibilityFindingInput[];
}

function emptyEvidence(overrides: Partial<IFindingEvidence> = {}): IFindingEvidence {
  return {
    selector: null,
    snippet: null,
    url: null,
    value: null,
    expected: null,
    viewport: '1440x900',
    ...overrides,
  };
}

function truncate(value: string, maxLength: number): string {
  const normalized = value.replace(/\s+/g, ' ').trim();
  if (normalized.length <= maxLength) return normalized;
  return `${normalized.slice(0, maxLength - 1)}…`;
}

function mapImpactToSeverity(impact: AxeImpact): { severity: FindingSeverity; penalty: number } {
  switch (impact) {
    case 'critical':
      return { severity: 'critical', penalty: 20 };
    case 'serious':
      return { severity: 'high', penalty: 12 };
    case 'moderate':
      return { severity: 'medium', penalty: 6 };
    case 'minor':
      return { severity: 'low', penalty: 3 };
    default:
      return { severity: 'medium', penalty: 6 };
  }
}

function extractFirstSelector(nodes: AxeNodePayload[]): string | null {
  for (const node of nodes) {
    if (Array.isArray(node.target) && node.target.length > 0) {
      const joined = node.target
        .map((part) => (typeof part === 'string' ? part : JSON.stringify(part)))
        .join(' ');
      if (joined.trim().length > 0) {
        return truncate(joined, 500);
      }
    }
  }
  return null;
}

function buildEmptyAccessibilityMetrics(): AccessibilityMetricsDto {
  return {
    violationCount: null,
    passCount: null,
    incompleteCount: null,
    inapplicableCount: null,
    affectedNodesCount: null,
    criticalCount: null,
    seriousCount: null,
    moderateCount: null,
    minorCount: null,
    wcagTagsDetected: [],
    source: 'axe-core',
  };
}

function sanitizeCount(value: number | undefined): number {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) {
    return 0;
  }
  return Math.round(value);
}

/**
 * Deterministic, evidence-based accessibility analyzer backed by real axe-core scan output.
 * Never fabricates scores when axe-core did not evaluate any rules.
 */
export function analyzeAccessibility(
  payload: AxeScanPayload | null | undefined,
  pageUrl: string,
): AccessibilityAnalysisResult {
  if (!payload || !Array.isArray(payload.violations)) {
    return {
      score: null,
      metrics: buildEmptyAccessibilityMetrics(),
      findings: [],
    };
  }

  const passCount = sanitizeCount(payload.passCount);
  const incompleteCount = sanitizeCount(payload.incompleteCount);
  const inapplicableCount = sanitizeCount(payload.inapplicableCount);
  const violationCount = payload.violations.length;

  // Return null score if axe-core evaluated zero rules (no fake 100/100 score).
  if (violationCount === 0 && passCount === 0) {
    return {
      score: null,
      metrics: buildEmptyAccessibilityMetrics(),
      findings: [],
    };
  }

  const safePageUrl = pageUrl.slice(0, 2048);
  const findings: AccessibilityFindingInput[] = [];
  const wcagTags = new Set<string>();
  let deductions = 0;
  let affectedNodesCount = 0;
  let criticalCount = 0;
  let seriousCount = 0;
  let moderateCount = 0;
  let minorCount = 0;

  for (const violation of payload.violations) {
    const nodes = Array.isArray(violation.nodes) ? violation.nodes : [];
    const nodeCount = Math.max(nodes.length, sanitizeCount(violation.totalNodeCount));
    affectedNodesCount += nodeCount;

    const { severity, penalty } = mapImpactToSeverity(violation.impact);
    deductions += penalty;

    if (violation.impact === 'critical') criticalCount += 1;
    else if (violation.impact === 'serious') seriousCount += 1;
    else if (violation.impact === 'minor') minorCount += 1;
    else moderateCount += 1;

    const tags = Array.isArray(violation.tags) ? violation.tags : [];
    for (const tag of tags) {
      if (typeof tag === 'string' && /^(?:wcag|best-practice)/i.test(tag) && wcagTags.size < 30) {
        wcagTags.add(tag.toLowerCase().slice(0, 40));
      }
    }

    const firstNode = nodes[0];
    const selector = extractFirstSelector(nodes);
    const snippet = firstNode?.html ? truncate(firstNode.html, 1000) : null;
    const ruleIdRaw =
      typeof violation.id === 'string' && violation.id.trim().length > 0
        ? violation.id.trim()
        : 'unknown-rule';
    const ruleId = `a11y-${ruleIdRaw}`.slice(0, 120);
    const title = truncate(violation.help || `Accessibility violation: ${ruleIdRaw}`, 200);
    const baseDescription =
      violation.description || 'axe-core reported an accessibility violation.';
    const description = truncate(
      nodeCount > 0 ? `${baseDescription} Affected elements: ${nodeCount}.` : baseDescription,
      2000,
    );
    const impactLabel = violation.impact ? `${violation.impact} impact` : 'Accessibility impact';
    const impact = truncate(
      tags.length > 0
        ? `${impactLabel} (${tags.filter((t) => /^wcag/i.test(t)).join(', ') || 'best-practice'}).`
        : `${impactLabel} for assistive technology and keyboard users.`,
      1000,
    );
    const safeHelpUrl =
      typeof violation.helpUrl === 'string' && /^https?:\/\//i.test(violation.helpUrl)
        ? violation.helpUrl.slice(0, 500)
        : null;
    const failureSummary = firstNode?.failureSummary ? truncate(firstNode.failureSummary, 800) : '';
    const recommendation = truncate(
      [
        failureSummary || violation.help || 'Remediate the reported accessibility violation.',
        safeHelpUrl ? `Reference: ${safeHelpUrl}` : '',
      ]
        .filter(Boolean)
        .join(' '),
      2000,
    );

    findings.push({
      category: 'accessibility',
      severity,
      ruleId,
      title,
      description,
      impact,
      recommendation,
      source: 'axe-core',
      evidence: emptyEvidence({
        selector,
        snippet,
        url: safePageUrl,
        value: `${nodeCount} affected node(s)`,
        expected: '0 violations',
      }),
    });
  }

  const score = Math.max(0, Math.min(100, 100 - deductions));

  return {
    score,
    metrics: {
      violationCount,
      passCount,
      incompleteCount,
      inapplicableCount,
      affectedNodesCount,
      criticalCount,
      seriousCount,
      moderateCount,
      minorCount,
      wcagTagsDetected: Array.from(wcagTags).sort(),
      source: 'axe-core',
    },
    findings,
  };
}
