import { describe, expect, it } from 'vitest';
import {
  analyzeAccessibility,
  type AxeScanPayload,
} from '../src/modules/analyzers/accessibility/accessibility.analyzer.js';

describe('Accessibility analyzer (Phase 8)', () => {
  it('scores a clean axe-core result 100 with zero accessibility findings', () => {
    const result = analyzeAccessibility(
      {
        violations: [],
        passCount: 24,
        incompleteCount: 1,
        inapplicableCount: 12,
      },
      'https://a11y.example.com/',
    );

    expect(result.score).toBe(100);
    expect(result.findings).toHaveLength(0);
    expect(result.metrics).toMatchObject({
      violationCount: 0,
      passCount: 24,
      incompleteCount: 1,
      inapplicableCount: 12,
      affectedNodesCount: 0,
      criticalCount: 0,
      seriousCount: 0,
      moderateCount: 0,
      minorCount: 0,
      source: 'axe-core',
    });
  });

  it('returns null score (never fake 100) when payload is null or zero rules were evaluated', () => {
    expect(analyzeAccessibility(null, 'https://empty.example.com/').score).toBeNull();
    expect(
      analyzeAccessibility(
        { violations: [], passCount: 0, incompleteCount: 0, inapplicableCount: 0 },
        'https://empty.example.com/',
      ).score,
    ).toBeNull();
  });

  it('maps axe-core impacts to SiteSage severities, aggregates affected nodes, and extracts WCAG tags', () => {
    const payload: AxeScanPayload = {
      passCount: 15,
      incompleteCount: 2,
      inapplicableCount: 8,
      violations: [
        {
          id: 'image-alt',
          impact: 'critical',
          tags: ['wcag2a', 'wcag111', 'cat.text-alternatives'],
          description: 'Ensures <img> elements have alternate text.',
          help: 'Images must have alternate text',
          helpUrl: 'https://dequeuniversity.com/rules/axe/4.10/image-alt',
          nodes: [
            {
              html: '<img src="/a.png">',
              target: ['img.hero'],
              failureSummary: 'Fix any of the following: Element does not have an alt attribute',
            },
            {
              html: '<img src="/b.png">',
              target: ['img.thumb'],
            },
          ],
        },
        {
          id: 'color-contrast',
          impact: 'serious',
          tags: ['wcag2aa', 'wcag143'],
          description: 'Ensures contrast between foreground and background meets WCAG AA.',
          help: 'Elements must meet minimum color contrast ratio thresholds',
          helpUrl: 'javascript:alert(1)',
          nodes: [{ html: '<p class="muted">Low</p>', target: ['p.muted'] }],
        },
        {
          id: 'region',
          impact: 'moderate',
          tags: ['best-practice'],
          description: 'Ensures all page content is contained by landmarks.',
          help: 'All page content should be contained by landmarks',
          nodes: [{ html: '<div>Loose</div>', target: ['div'] }],
        },
        {
          id: 'landmark-one-main',
          impact: 'minor',
          tags: ['best-practice'],
          description: 'Ensures the document has a main landmark.',
          help: 'Document should have one main landmark',
          nodes: [{ html: '<html>...</html>', target: ['html'] }],
        },
      ],
    };

    const result = analyzeAccessibility(payload, 'https://a11y.example.com/');
    // Deductions: 20 (critical) + 12 (serious) + 6 (moderate) + 3 (minor) = 41 -> score 59
    expect(result.score).toBe(59);
    expect(result.metrics).toMatchObject({
      violationCount: 4,
      affectedNodesCount: 5,
      criticalCount: 1,
      seriousCount: 1,
      moderateCount: 1,
      minorCount: 1,
      wcagTagsDetected: ['best-practice', 'wcag111', 'wcag143', 'wcag2a', 'wcag2aa'],
    });

    const imageAlt = result.findings.find((f) => f.ruleId === 'a11y-image-alt');
    expect(imageAlt?.severity).toBe('critical');
    expect(imageAlt?.evidence.selector).toBe('img.hero');
    expect(imageAlt?.evidence.value).toBe('2 affected node(s)');
    expect(imageAlt?.recommendation).toContain(
      'https://dequeuniversity.com/rules/axe/4.10/image-alt',
    );

    const contrast = result.findings.find((f) => f.ruleId === 'a11y-color-contrast');
    expect(contrast?.severity).toBe('high');
    // Non-HTTP helpUrl must never be surfaced in recommendation
    expect(contrast?.recommendation).not.toContain('javascript:');
  });

  it('clamps score at 0 for severe violations and caps evidence URL at 2048 chars', () => {
    const violations = Array.from({ length: 8 }, (_, idx) => ({
      id: `critical-${idx}`,
      impact: 'critical' as const,
      tags: ['wcag2a'],
      description: 'Severe violation',
      help: `Severe rule ${idx}`,
      nodes: [{ html: '<div />', target: [`#el-${idx}`] }],
    }));

    const result = analyzeAccessibility(
      { violations, passCount: 2, incompleteCount: 0, inapplicableCount: 0 },
      `https://a11y.example.com/${'x'.repeat(2500)}`,
    );
    expect(result.score).toBe(0);
    expect(result.findings[0]?.evidence.url).toHaveLength(2048);
  });

  it('counts null-impact violations as moderate (matching medium severity), handles empty rule IDs, and preserves totalNodeCount when sampled', () => {
    const result = analyzeAccessibility(
      {
        passCount: 5,
        incompleteCount: 0,
        inapplicableCount: 0,
        violations: [
          {
            id: '   ',
            impact: null,
            description: 'Unspecified impact violation.',
            help: 'Fix unspecified issue',
            totalNodeCount: 42,
            nodes: [{ html: '<span>Sample</span>', target: ['span.sample'] }],
          },
        ],
      },
      'https://edge.example.com/',
    );

    expect(result.metrics.moderateCount).toBe(1);
    expect(result.metrics.minorCount).toBe(0);
    expect(result.metrics.affectedNodesCount).toBe(42);
    expect(result.findings[0]?.severity).toBe('medium');
    expect(result.findings[0]?.ruleId).toBe('a11y-unknown-rule');
    expect(result.findings[0]?.evidence.value).toBe('42 affected node(s)');
  });
});
