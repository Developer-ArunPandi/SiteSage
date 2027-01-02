import { describe, expect, it } from 'vitest';
import { analyzeSeo } from '../src/modules/analyzers/seo/seo.analyzer.js';

const WELL_OPTIMIZED_HTML = `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <title>SiteSage — Website Engineering Intelligence Platform</title>
    <meta name="description" content="Audit public websites for performance, SEO, accessibility, responsive layout, and technical reliability with evidence-backed engineering insights." />
    <link rel="canonical" href="https://example.com/features" />
    <meta property="og:title" content="SiteSage Features" />
    <meta property="og:description" content="Evidence-backed website engineering audits." />
    <meta property="og:image" content="https://example.com/og.png" />
    <meta name="twitter:card" content="summary_large_image" />
    <script type="application/ld+json">{"@context":"https://schema.org","@type":"SoftwareApplication","name":"SiteSage"}</script>
  </head>
  <body>
    <main>
      <h1>Website Engineering Intelligence</h1>
      <h2>Performance Diagnostics</h2>
      <img src="/chart.png" alt="Core Web Vitals chart" />
      <img src="/divider.svg" alt="" />
      <a href="/pricing">View pricing</a>
      <a href="https://docs.example.com" aria-label="External documentation">Docs</a>
    </main>
  </body>
</html>`;

describe('SEO analyzer (Phase 7)', () => {
  it('scores a well-optimized HTML document 100 with zero SEO findings', () => {
    const result = analyzeSeo(WELL_OPTIMIZED_HTML, 'https://example.com/features/');
    expect(result.score).toBe(100);
    expect(result.findings).toHaveLength(0);
    expect(result.metrics).toMatchObject({
      title: 'SiteSage — Website Engineering Intelligence Platform',
      isIndexable: true,
      canonicalMatchesPage: true,
      htmlLang: 'en',
      hasViewportMeta: true,
      h1Count: 1,
      skippedHeadingLevels: 0,
      imageCount: 2,
      imagesMissingAlt: 0,
      internalLinkCount: 1,
      externalLinkCount: 1,
      linksMissingText: 0,
      openGraphTagsCount: 3,
      hasTwitterCard: true,
      structuredDataCount: 1,
      structuredDataInvalidCount: 0,
      source: 'cheerio',
    });
  });

  it('returns null score and empty findings when HTML is empty (no fake scores)', () => {
    const result = analyzeSeo('   ', 'https://example.com/');
    expect(result.score).toBeNull();
    expect(result.findings).toHaveLength(0);
    expect(result.metrics.isIndexable).toBeNull();
    expect(result.metrics.title).toBeNull();
  });

  it('detects missing tags, noindex meta, heading skips, missing alt, empty links, OG, and invalid JSON-LD', () => {
    const brokenHtml = `<!doctype html>
<html>
  <head>
    <meta name="robots" content="noindex, nofollow" />
    <script type="application/ld+json">{ invalid json</script>
  </head>
  <body>
    <h2>Skipped H1</h2>
    <h4>Skipped H3</h4>
    <img src="/no-alt.jpg" />
    <a href="/empty"></a>
  </body>
</html>`;

    const result = analyzeSeo(brokenHtml, 'https://broken.example.com/');
    expect(result.score).not.toBeNull();
    expect(result.score!).toBeLessThan(30);
    expect(result.metrics.isIndexable).toBe(false);
    expect(result.metrics.imagesMissingAlt).toBe(1);
    expect(result.metrics.linksMissingText).toBe(1);
    expect(result.metrics.skippedHeadingLevels).toBe(1);
    expect(result.metrics.structuredDataInvalidCount).toBe(1);

    const ruleIds = result.findings.map((f) => f.ruleId);
    expect(ruleIds).toEqual(
      expect.arrayContaining([
        'seo-missing-title',
        'seo-missing-meta-description',
        'seo-noindex',
        'seo-missing-canonical',
        'seo-missing-html-lang',
        'seo-missing-viewport',
        'seo-missing-h1',
        'seo-skipped-heading-level',
        'seo-images-missing-alt',
        'seo-links-missing-text',
        'seo-missing-open-graph',
        'seo-missing-twitter-card',
        'seo-invalid-structured-data',
      ]),
    );
  });

  it('detects X-Robots-Tag noindex header even when HTML meta robots is absent', () => {
    const result = analyzeSeo(WELL_OPTIMIZED_HTML, 'https://example.com/features', {
      'X-Robots-Tag': 'noindex, nosnippet',
    });
    expect(result.metrics.isIndexable).toBe(false);
    expect(result.metrics.xRobotsTag).toBe('noindex, nosnippet');
    expect(result.findings.map((f) => f.ruleId)).toEqual(['seo-noindex']);
    expect(result.score).toBe(80);
  });

  it('resolves relative canonicals, flags canonical mismatches, and rejects invalid canonicals', () => {
    const relativeHtml = WELL_OPTIMIZED_HTML.replace(
      'href="https://example.com/features"',
      'href="/features"',
    );
    expect(
      analyzeSeo(relativeHtml, 'https://example.com/features').metrics.canonicalMatchesPage,
    ).toBe(true);

    const mismatchHtml = WELL_OPTIMIZED_HTML.replace(
      'href="https://example.com/features"',
      'href="https://example.com/other-page"',
    );
    const mismatch = analyzeSeo(mismatchHtml, 'https://example.com/features');
    expect(mismatch.metrics.canonicalMatchesPage).toBe(false);
    expect(mismatch.findings.map((f) => f.ruleId)).toContain('seo-canonical-mismatch');

    const invalidHtml = WELL_OPTIMIZED_HTML.replace(
      'href="https://example.com/features"',
      'href="javascript:alert(1)"',
    );
    const invalid = analyzeSeo(invalidHtml, 'https://example.com/features');
    expect(invalid.findings.map((f) => f.ruleId)).toContain('seo-invalid-canonical');
  });

  it('flags short/long title & description, multiple H1s, and caps evidence URLs to 2048 chars', () => {
    const longTitle = 'T'.repeat(80);
    const shortDesc = 'Too short.';
    const html = `<!doctype html>
<html lang="en">
  <head>
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <title>${longTitle}</title>
    <meta name="description" content="${shortDesc}" />
    <link rel="canonical" href="https://example.com/page" />
    <meta property="og:title" content="X" />
    <meta property="og:description" content="Y" />
    <meta property="og:image" content="https://example.com/img.png" />
    <meta name="twitter:card" content="summary" />
  </head>
  <body>
    <h1>First</h1>
    <h1>Second</h1>
  </body>
</html>`;
    const longUrl = `https://example.com/${'a'.repeat(2500)}`;
    const result = analyzeSeo(html, longUrl);
    const ruleIds = result.findings.map((f) => f.ruleId);
    expect(ruleIds).toEqual(
      expect.arrayContaining([
        'seo-title-length',
        'seo-meta-description-length',
        'seo-multiple-h1',
      ]),
    );
    for (const finding of result.findings) {
      if (finding.evidence.url) {
        expect(finding.evidence.url.length).toBeLessThanOrEqual(2048);
      }
    }
  });

  it('detects X-Robots-Tag: none, googlebot:noindex, duplicate canonicals, and non-object JSON-LD', () => {
    const html = WELL_OPTIMIZED_HTML.replace(
      '<link rel="canonical" href="https://example.com/features" />',
      '<link rel="canonical" href="https://example.com/features" /><link rel="canonical" href="https://example.com/alt" />',
    ).replace(
      '{"@context":"https://schema.org","@type":"SoftwareApplication","name":"SiteSage"}',
      '"just-a-string"',
    );

    const noneResult = analyzeSeo(html, 'https://example.com/features', {
      'X-Robots-Tag': 'none',
    });
    expect(noneResult.metrics.isIndexable).toBe(false);
    expect(noneResult.metrics.structuredDataInvalidCount).toBe(1);
    expect(noneResult.findings.map((f) => f.ruleId)).toEqual(
      expect.arrayContaining([
        'seo-noindex',
        'seo-multiple-canonical',
        'seo-invalid-structured-data',
      ]),
    );

    const botResult = analyzeSeo(WELL_OPTIMIZED_HTML, 'https://example.com/features', {
      'X-Robots-Tag': 'googlebot:noindex',
    });
    expect(botResult.metrics.isIndexable).toBe(false);
  });

  it('guards safely against lone UTF-16 surrogates and pathologically nested HTML', () => {
    const surrogateHtml = `${WELL_OPTIMIZED_HTML}\uD800\uDC00\uDC00\uD800`;
    const safeSurrogate = analyzeSeo(surrogateHtml, 'https://example.com/features');
    expect(safeSurrogate.score).toBe(100);

    const deeplyNested = `${'<div>'.repeat(800)}deep${'</div>'.repeat(800)}`;
    const safeNested = analyzeSeo(deeplyNested, 'https://example.com/deep');
    expect(safeNested.score).toBeNull();
    expect(safeNested.findings).toHaveLength(0);
  });
});
