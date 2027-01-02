import type { FindingSeverity, SeoMetricsDto } from '@sitesage/shared';
import * as cheerio from 'cheerio';
import type { FindingSource, IFindingEvidence } from '../../../models/index.js';

export interface SeoFindingInput {
  category: 'seo';
  severity: FindingSeverity;
  ruleId: string;
  title: string;
  description: string;
  impact: string;
  recommendation: string;
  source: FindingSource;
  evidence: IFindingEvidence;
}

export interface SeoAnalysisResult {
  score: number | null;
  metrics: SeoMetricsDto;
  findings: SeoFindingInput[];
}

const MAX_HTML_INPUT_CHARS = 2 * 1024 * 1024;
const MAX_HTML_ELEMENT_COUNT = 25_000;
const TITLE_MIN_LENGTH = 15;
const TITLE_MAX_LENGTH = 65;
const META_DESC_MIN_LENGTH = 50;
const META_DESC_MAX_LENGTH = 160;

/**
 * Neutralizes unpaired UTF-16 surrogates (e.g. from arbitrary target HTML or slice boundaries)
 * to mitigate parse5 low-surrogate DoS advisories (GHSA-wp8c-jm64-5g84).
 */
function stripLoneSurrogates(input: string): string {
  return input.replace(
    /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/g,
    '\uFFFD',
  );
}

/**
 * Fast O(n) heuristic guard rejecting pathological tag counts or extreme nesting depth
 * before invoking Cheerio/domutils (mitigates quadratic traversal / stack overflow DoS).
 */
function isSafeHtmlForParsing(html: string): boolean {
  let tagCount = 0;
  let openDepth = 0;
  const maxDepth = 512;
  const voidTags = new Set([
    'area',
    'base',
    'br',
    'col',
    'embed',
    'hr',
    'img',
    'input',
    'link',
    'meta',
    'param',
    'source',
    'track',
    'wbr',
  ]);
  const tagPattern = /<(\/?)([a-zA-Z][a-zA-Z0-9-]*)(?:\s[^>]*)?(\/?)>/g;
  let match: RegExpExecArray | null;
  while ((match = tagPattern.exec(html)) !== null) {
    tagCount += 1;
    if (tagCount > MAX_HTML_ELEMENT_COUNT) return false;
    const isClosing = match[1] === '/';
    const tagName = (match[2] ?? '').toLowerCase();
    const isSelfClosing = match[3] === '/' || voidTags.has(tagName);
    if (isClosing) {
      openDepth = Math.max(0, openDepth - 1);
    } else if (!isSelfClosing) {
      openDepth += 1;
      if (openDepth > maxDepth) return false;
    }
  }
  return true;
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

function normalizeUrlForComparison(raw: string): string | null {
  try {
    const parsed = new URL(raw);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return null;
    parsed.hash = '';
    const pathname = parsed.pathname.replace(/\/+$/, '') || '/';
    return `${parsed.origin.toLowerCase()}${pathname}${parsed.search}`;
  } catch {
    return null;
  }
}

function getHeaderCaseInsensitive(
  headers: Record<string, string | undefined> | undefined,
  targetName: string,
): string | null {
  if (!headers) return null;
  const lowerTarget = targetName.toLowerCase();
  for (const [key, value] of Object.entries(headers)) {
    if (key.toLowerCase() === lowerTarget && typeof value === 'string') {
      const trimmed = value.trim();
      return trimmed.length > 0 ? trimmed.slice(0, 500) : null;
    }
  }
  return null;
}

function containsNoindex(directive: string | null): boolean {
  if (!directive) return false;
  return /(?:^|[\s,:])(?:noindex|none)(?:$|[\s,])/i.test(directive);
}

function buildEmptySeoMetrics(): SeoMetricsDto {
  return {
    title: null,
    titleLength: null,
    metaDescription: null,
    metaDescriptionLength: null,
    canonicalUrl: null,
    canonicalMatchesPage: null,
    metaRobots: null,
    xRobotsTag: null,
    isIndexable: null,
    htmlLang: null,
    hasViewportMeta: null,
    h1Count: null,
    headingCount: null,
    skippedHeadingLevels: null,
    imageCount: null,
    imagesMissingAlt: null,
    internalLinkCount: null,
    externalLinkCount: null,
    linksMissingText: null,
    openGraphTagsCount: null,
    hasTwitterCard: null,
    structuredDataCount: null,
    structuredDataInvalidCount: null,
    source: 'cheerio',
  };
}

/**
 * Deterministic, evidence-based SEO analyzer powered by Cheerio.
 * Operates strictly on already-captured HTML and headers — performs zero outbound network requests.
 */
export function analyzeSeo(
  rawHtml: string,
  pageUrl: string,
  responseHeaders?: Record<string, string | undefined>,
): SeoAnalysisResult {
  const truncatedHtml = typeof rawHtml === 'string' ? rawHtml.slice(0, MAX_HTML_INPUT_CHARS) : '';
  const html = stripLoneSurrogates(truncatedHtml);
  if (html.trim().length === 0 || !isSafeHtmlForParsing(html)) {
    return {
      score: null,
      metrics: buildEmptySeoMetrics(),
      findings: [],
    };
  }

  const safePageUrl = pageUrl.slice(0, 2048);
  let $: cheerio.CheerioAPI;
  try {
    $ = cheerio.load(html);
  } catch {
    return {
      score: null,
      metrics: buildEmptySeoMetrics(),
      findings: [],
    };
  }
  const findings: SeoFindingInput[] = [];
  let deductions = 0;

  const addFinding = (penalty: number, finding: SeoFindingInput) => {
    deductions += penalty;
    findings.push(finding);
  };

  // 1. Document <title>
  const rawTitle = $('head title').first().text() || $('title').first().text();
  const titleText = rawTitle.replace(/\s+/g, ' ').trim();
  const title = titleText.length > 0 ? titleText.slice(0, 512) : null;
  const titleLength = titleText.length;

  if (!title) {
    addFinding(20, {
      category: 'seo',
      severity: 'high',
      ruleId: 'seo-missing-title',
      title: 'Missing or empty <title> element',
      description: 'The document does not contain a non-empty <title> tag.',
      impact:
        'Search engines use the title as the primary clickable headline in search results; missing titles severely hurt rankings and click-through rate.',
      recommendation:
        'Add a concise, unique <title> element in <head> describing the page topic (recommended 15–65 characters).',
      source: 'cheerio',
      evidence: emptyEvidence({
        selector: 'head > title',
        url: safePageUrl,
        value: 'Missing',
        expected: `${TITLE_MIN_LENGTH}–${TITLE_MAX_LENGTH} characters`,
      }),
    });
  } else if (titleLength < TITLE_MIN_LENGTH || titleLength > TITLE_MAX_LENGTH) {
    const isTooShort = titleLength < TITLE_MIN_LENGTH;
    addFinding(5, {
      category: 'seo',
      severity: 'low',
      ruleId: 'seo-title-length',
      title: isTooShort ? 'Document <title> is too short' : 'Document <title> may be truncated',
      description: `The <title> tag is ${titleLength} characters long, outside the recommended ${TITLE_MIN_LENGTH}–${TITLE_MAX_LENGTH} character range.`,
      impact: isTooShort
        ? 'Short titles miss valuable context and keywords for search engines and users.'
        : 'Long titles are frequently truncated with an ellipsis in search engine results.',
      recommendation: isTooShort
        ? 'Expand the title to clearly describe the page topic and brand.'
        : 'Trim the title to keep primary keywords within the first 60–65 characters.',
      source: 'cheerio',
      evidence: emptyEvidence({
        selector: 'head > title',
        snippet: truncate(titleText, 120),
        url: safePageUrl,
        value: `${titleLength} chars`,
        expected: `${TITLE_MIN_LENGTH}–${TITLE_MAX_LENGTH} chars`,
      }),
    });
  }

  // 2. Meta description
  const metaDescEl = $('meta').filter(
    (_, el) => $(el).attr('name')?.toLowerCase() === 'description',
  );
  const rawDesc = metaDescEl.first().attr('content') ?? '';
  const descText = rawDesc.replace(/\s+/g, ' ').trim();
  const metaDescription = descText.length > 0 ? descText.slice(0, 1000) : null;
  const metaDescriptionLength = descText.length;

  if (!metaDescription) {
    addFinding(15, {
      category: 'seo',
      severity: 'medium',
      ruleId: 'seo-missing-meta-description',
      title: 'Missing meta description',
      description: 'No non-empty <meta name="description"> tag was found on the page.',
      impact:
        'Without a meta description, search engines generate arbitrary snippets from page text, often reducing click-through rate.',
      recommendation: `Add a unique <meta name="description" content="..."> summarizing the page value (${META_DESC_MIN_LENGTH}–${META_DESC_MAX_LENGTH} characters).`,
      source: 'cheerio',
      evidence: emptyEvidence({
        selector: 'meta[name="description"]',
        url: safePageUrl,
        value: 'Missing',
        expected: `${META_DESC_MIN_LENGTH}–${META_DESC_MAX_LENGTH} characters`,
      }),
    });
  } else if (
    metaDescriptionLength < META_DESC_MIN_LENGTH ||
    metaDescriptionLength > META_DESC_MAX_LENGTH
  ) {
    const isTooShort = metaDescriptionLength < META_DESC_MIN_LENGTH;
    addFinding(5, {
      category: 'seo',
      severity: 'low',
      ruleId: 'seo-meta-description-length',
      title: isTooShort
        ? 'Meta description is too short'
        : 'Meta description exceeds recommended length',
      description: `Meta description is ${metaDescriptionLength} characters long (recommended ${META_DESC_MIN_LENGTH}–${META_DESC_MAX_LENGTH}).`,
      impact: isTooShort
        ? 'Brief descriptions provide limited context for users deciding whether to click.'
        : 'Overly long descriptions are truncated in search snippets.',
      recommendation: `Adjust the meta description to stay between ${META_DESC_MIN_LENGTH} and ${META_DESC_MAX_LENGTH} characters.`,
      source: 'cheerio',
      evidence: emptyEvidence({
        selector: 'meta[name="description"]',
        snippet: truncate(descText, 180),
        url: safePageUrl,
        value: `${metaDescriptionLength} chars`,
        expected: `${META_DESC_MIN_LENGTH}–${META_DESC_MAX_LENGTH} chars`,
      }),
    });
  }

  // 3. Indexability (meta robots, googlebot, X-Robots-Tag header)
  const robotsValues: string[] = [];
  $('meta').each((_, el) => {
    const name = $(el).attr('name')?.toLowerCase();
    if (name === 'robots' || name === 'googlebot') {
      const content = $(el).attr('content')?.trim();
      if (content) robotsValues.push(content);
    }
  });
  const metaRobots = robotsValues.length > 0 ? robotsValues.join('; ').slice(0, 500) : null;
  const xRobotsTag = getHeaderCaseInsensitive(responseHeaders, 'x-robots-tag');
  const blockedByMeta = containsNoindex(metaRobots);
  const blockedByHeader = containsNoindex(xRobotsTag);
  const isIndexable = !(blockedByMeta || blockedByHeader);

  if (!isIndexable) {
    const directiveSource =
      blockedByHeader && blockedByMeta
        ? `meta robots (${metaRobots}) and X-Robots-Tag (${xRobotsTag})`
        : blockedByHeader
          ? `X-Robots-Tag (${xRobotsTag})`
          : `meta robots (${metaRobots})`;

    addFinding(20, {
      category: 'seo',
      severity: 'high',
      ruleId: 'seo-noindex',
      title: 'Page is blocked from search engine indexing',
      description: `A noindex directive was detected via ${directiveSource}.`,
      impact: 'Search engines will exclude this page from search results entirely.',
      recommendation:
        'Remove the noindex directive if this page should be discoverable in organic search.',
      source: 'cheerio',
      evidence: emptyEvidence({
        selector: blockedByMeta ? 'meta[name="robots"]' : null,
        url: safePageUrl,
        value: directiveSource.slice(0, 500),
        expected: 'Indexable (no noindex directive)',
      }),
    });
  }

  // 4. Canonical link
  const canonicalEl = $('link').filter(
    (_, el) => $(el).attr('rel')?.toLowerCase().split(/\s+/).includes('canonical') ?? false,
  );
  const rawCanonical = canonicalEl.first().attr('href')?.trim() ?? '';
  let canonicalUrl: string | null = null;
  let canonicalMatchesPage: boolean | null = null;

  if (canonicalEl.length > 1) {
    addFinding(5, {
      category: 'seo',
      severity: 'medium',
      ruleId: 'seo-multiple-canonical',
      title: 'Multiple canonical link tags detected',
      description: `Found ${canonicalEl.length} <link rel="canonical"> tags in the document.`,
      impact: 'Conflicting canonical hints may cause search engines to ignore all of them.',
      recommendation: 'Keep exactly one <link rel="canonical"> tag pointing to the preferred URL.',
      source: 'cheerio',
      evidence: emptyEvidence({
        selector: 'link[rel="canonical"]',
        url: safePageUrl,
        value: `${canonicalEl.length} canonical tags`,
        expected: '1 canonical tag',
      }),
    });
  }

  if (!rawCanonical) {
    addFinding(10, {
      category: 'seo',
      severity: 'medium',
      ruleId: 'seo-missing-canonical',
      title: 'Missing canonical link tag',
      description: 'No <link rel="canonical"> element was found in the document.',
      impact:
        'Query parameters, trailing slashes, or mirrors can split ranking signals across duplicate URLs.',
      recommendation:
        'Add a self-referencing <link rel="canonical" href="..."> pointing to the preferred absolute URL.',
      source: 'cheerio',
      evidence: emptyEvidence({
        selector: 'link[rel="canonical"]',
        url: safePageUrl,
        value: 'Missing',
        expected: 'Valid absolute canonical URL',
      }),
    });
  } else {
    try {
      const resolved = new URL(rawCanonical, safePageUrl);
      if (resolved.protocol !== 'http:' && resolved.protocol !== 'https:') {
        throw new Error('Non-HTTP canonical protocol');
      }
      canonicalUrl = resolved.toString().slice(0, 2048);
      const normCanonical = normalizeUrlForComparison(canonicalUrl);
      const normPage = normalizeUrlForComparison(safePageUrl);
      canonicalMatchesPage =
        normCanonical !== null && normPage !== null ? normCanonical === normPage : null;

      if (canonicalMatchesPage === false) {
        addFinding(5, {
          category: 'seo',
          severity: 'low',
          ruleId: 'seo-canonical-mismatch',
          title: 'Canonical URL points to a different page',
          description: `The canonical tag resolves to ${canonicalUrl}, which differs from the scanned URL ${safePageUrl}.`,
          impact:
            'Search engines may consolidate indexing signals onto the canonical target instead of this URL.',
          recommendation:
            'Confirm this page is intentionally canonicalized elsewhere; otherwise update the tag to reference itself.',
          source: 'cheerio',
          evidence: emptyEvidence({
            selector: 'link[rel="canonical"]',
            url: canonicalUrl,
            value: canonicalUrl,
            expected: safePageUrl,
          }),
        });
      }
    } catch {
      canonicalUrl = rawCanonical.slice(0, 2048);
      canonicalMatchesPage = false;
      addFinding(10, {
        category: 'seo',
        severity: 'medium',
        ruleId: 'seo-invalid-canonical',
        title: 'Invalid canonical URL',
        description: `The <link rel="canonical"> value "${truncate(rawCanonical, 120)}" is not a valid http(s) URL.`,
        impact: 'Crawlers ignore malformed canonical tags, weakening duplicate-content control.',
        recommendation: 'Set href to a valid absolute https:// canonical URL.',
        source: 'cheerio',
        evidence: emptyEvidence({
          selector: 'link[rel="canonical"]',
          url: safePageUrl,
          value: truncate(rawCanonical, 200),
          expected: 'Valid http(s) URL',
        }),
      });
    }
  }

  // 5. HTML lang attribute
  const rawLang = $('html').first().attr('lang')?.trim() ?? '';
  const htmlLang = rawLang.length > 0 ? rawLang.slice(0, 64) : null;
  if (!htmlLang) {
    addFinding(5, {
      category: 'seo',
      severity: 'low',
      ruleId: 'seo-missing-html-lang',
      title: 'Missing lang attribute on <html>',
      description: 'The root <html> element does not declare a language via the lang attribute.',
      impact:
        'Reduces language-detection accuracy for search engines, browsers, and assistive technologies.',
      recommendation: 'Add a valid BCP 47 language attribute such as <html lang="en">.',
      source: 'cheerio',
      evidence: emptyEvidence({
        selector: 'html',
        url: safePageUrl,
        value: 'Missing',
        expected: 'Valid BCP 47 lang attribute (e.g. "en")',
      }),
    });
  }

  // 6. Viewport meta tag (mobile indexing readiness)
  const hasViewportMeta =
    $('meta').filter((_, el) => {
      const name = $(el).attr('name')?.toLowerCase();
      const content = $(el).attr('content')?.trim() ?? '';
      return name === 'viewport' && content.length > 0;
    }).length > 0;

  if (!hasViewportMeta) {
    addFinding(10, {
      category: 'seo',
      severity: 'medium',
      ruleId: 'seo-missing-viewport',
      title: 'Missing mobile viewport meta tag',
      description: 'No <meta name="viewport"> tag with non-empty content was found.',
      impact:
        'Mobile browsers render the page zoomed out as a desktop layout, hurting mobile-first indexing and usability.',
      recommendation:
        'Add <meta name="viewport" content="width=device-width, initial-scale=1"> inside <head>.',
      source: 'cheerio',
      evidence: emptyEvidence({
        selector: 'meta[name="viewport"]',
        url: safePageUrl,
        value: 'Missing',
        expected: 'width=device-width, initial-scale=1',
      }),
    });
  }

  // 7. Heading hierarchy (h1 count & skipped levels)
  const headings = $('h1, h2, h3, h4, h5, h6');
  const h1Count = $('h1').length;
  const headingCount = headings.length;
  let skippedHeadingLevels = 0;
  let prevLevel = 0;
  let firstSkipSnippet: string | null = null;

  headings.each((_, el) => {
    const tag = el.tagName?.toLowerCase() ?? '';
    const level = Number(tag.replace('h', ''));
    if (!Number.isInteger(level) || level < 1 || level > 6) return;
    if (prevLevel > 0 && level > prevLevel + 1) {
      skippedHeadingLevels += 1;
      if (!firstSkipSnippet) {
        firstSkipSnippet = `h${prevLevel} → h${level}: ${truncate($(el).text(), 80)}`;
      }
    }
    prevLevel = level;
  });

  if (h1Count === 0) {
    addFinding(10, {
      category: 'seo',
      severity: 'medium',
      ruleId: 'seo-missing-h1',
      title: 'Missing primary <h1> heading',
      description: 'The page does not contain an <h1> element.',
      impact:
        'Weakens topical clarity for search engines and screen-reader users scanning page structure.',
      recommendation: 'Add a single descriptive <h1> heading summarizing the main page content.',
      source: 'cheerio',
      evidence: emptyEvidence({
        selector: 'h1',
        url: safePageUrl,
        value: '0 <h1> elements',
        expected: '1 <h1> element',
      }),
    });
  } else if (h1Count > 1) {
    addFinding(5, {
      category: 'seo',
      severity: 'low',
      ruleId: 'seo-multiple-h1',
      title: 'Multiple <h1> headings detected',
      description: `Found ${h1Count} <h1> elements on the page.`,
      impact:
        'While technically valid HTML5, multiple <h1> tags can dilute the primary page hierarchy.',
      recommendation:
        'Use a single primary <h1> for the main title and demote secondary section headings to <h2>–<h6>.',
      source: 'cheerio',
      evidence: emptyEvidence({
        selector: 'h1',
        url: safePageUrl,
        value: `${h1Count} <h1> elements`,
        expected: '1 <h1> element',
      }),
    });
  }

  if (skippedHeadingLevels > 0) {
    addFinding(5, {
      category: 'seo',
      severity: 'low',
      ruleId: 'seo-skipped-heading-level',
      title: 'Heading hierarchy skips levels',
      description: `Detected ${skippedHeadingLevels} skipped heading level transition(s) (for example, jumping from <h1> directly to <h3>).`,
      impact: 'Inconsistent heading order weakens document outline clarity for crawlers and users.',
      recommendation:
        'Maintain sequential heading nesting (h1 → h2 → h3) and use CSS classes for visual sizing.',
      source: 'cheerio',
      evidence: emptyEvidence({
        selector: 'h1, h2, h3, h4, h5, h6',
        snippet: firstSkipSnippet,
        url: safePageUrl,
        value: `${skippedHeadingLevels} skipped transition(s)`,
        expected: '0 skipped heading levels',
      }),
    });
  }

  // 8. Images missing alt attribute (alt="" decorative images are valid and NOT flagged)
  const images = $('img');
  const imageCount = images.length;
  let imagesMissingAlt = 0;
  let firstMissingAltSrc: string | null = null;

  images.each((_, el) => {
    const alt = $(el).attr('alt');
    if (alt === undefined) {
      imagesMissingAlt += 1;
      if (!firstMissingAltSrc) {
        const src = $(el).attr('src');
        firstMissingAltSrc = src ? truncate(src, 200) : null;
      }
    }
  });

  if (imagesMissingAlt > 0) {
    addFinding(10, {
      category: 'seo',
      severity: 'medium',
      ruleId: 'seo-images-missing-alt',
      title: 'Images missing alt attributes',
      description: `${imagesMissingAlt} of ${imageCount} <img> element(s) lack an alt attribute.`,
      impact:
        'Prevents search engines from indexing image context and breaks accessibility for screen-reader users.',
      recommendation:
        'Add concise descriptive alt text to meaningful images, or alt="" for purely decorative images.',
      source: 'cheerio',
      evidence: emptyEvidence({
        selector: 'img:not([alt])',
        snippet: firstMissingAltSrc ? `<img src="${firstMissingAltSrc}">` : null,
        url: safePageUrl,
        value: `${imagesMissingAlt} image(s) missing alt`,
        expected: 'All <img> tags define an alt attribute',
      }),
    });
  }

  // 9. Links (internal / external / missing accessible text)
  let pageOrigin: string | null = null;
  try {
    pageOrigin = new URL(safePageUrl).origin.toLowerCase();
  } catch {
    pageOrigin = null;
  }

  let internalLinkCount = 0;
  let externalLinkCount = 0;
  let linksMissingText = 0;
  let firstEmptyLinkHref: string | null = null;

  $('a[href]').each((_, el) => {
    const href = $(el).attr('href')?.trim() ?? '';
    if (!href) return;

    if (href.startsWith('#')) {
      internalLinkCount += 1;
    } else if (/^(?:mailto:|tel:|javascript:)/i.test(href)) {
      // Non-navigational URI schemes excluded from internal/external page counts.
    } else if (pageOrigin) {
      try {
        const resolved = new URL(href, safePageUrl);
        if (resolved.origin.toLowerCase() === pageOrigin) internalLinkCount += 1;
        else externalLinkCount += 1;
      } catch {
        // Ignore unparseable hrefs in link counts.
      }
    }

    const visibleText = $(el).text().replace(/\s+/g, ' ').trim();
    const ariaLabel = $(el).attr('aria-label')?.trim() ?? '';
    const titleAttr = $(el).attr('title')?.trim() ?? '';
    const imgAlt = $(el).find('img[alt]').first().attr('alt')?.trim() ?? '';

    if (!visibleText && !ariaLabel && !titleAttr && !imgAlt) {
      linksMissingText += 1;
      if (!firstEmptyLinkHref) {
        firstEmptyLinkHref = truncate(href, 200);
      }
    }
  });

  if (linksMissingText > 0) {
    addFinding(5, {
      category: 'seo',
      severity: 'low',
      ruleId: 'seo-links-missing-text',
      title: 'Links missing descriptive anchor text',
      description: `Found ${linksMissingText} link(s) without visible text, aria-label, title, or image alt text.`,
      impact:
        'Anchor text helps search engines understand destination pages and is essential for assistive technology.',
      recommendation:
        'Provide clear descriptive text inside each <a> tag or add an aria-label for icon-only links.',
      source: 'cheerio',
      evidence: emptyEvidence({
        selector: 'a[href]',
        snippet: firstEmptyLinkHref ? `<a href="${firstEmptyLinkHref}"></a>` : null,
        url: safePageUrl,
        value: `${linksMissingText} link(s) without text`,
        expected: 'All links have descriptive anchor text',
      }),
    });
  }

  // 10. Open Graph & Twitter Card metadata
  const ogTags = new Set<string>();
  let hasTwitterCard = false;

  $('meta').each((_, el) => {
    const property = $(el).attr('property')?.toLowerCase().trim() ?? '';
    const name = $(el).attr('name')?.toLowerCase().trim() ?? '';
    const content = $(el).attr('content')?.trim() ?? '';
    if (!content) return;

    if (property.startsWith('og:')) {
      ogTags.add(property);
    }
    if (name === 'twitter:card') {
      hasTwitterCard = true;
    }
  });

  const openGraphTagsCount = ogTags.size;
  const missingCoreOg = ['og:title', 'og:description', 'og:image'].filter(
    (tag) => !ogTags.has(tag),
  );
  if (missingCoreOg.length > 0) {
    addFinding(5, {
      category: 'seo',
      severity: 'low',
      ruleId: 'seo-missing-open-graph',
      title: 'Incomplete Open Graph social metadata',
      description: `Missing core Open Graph tag(s): ${missingCoreOg.join(', ')}.`,
      impact:
        'Shared links on social platforms and messaging apps may display poor or missing previews.',
      recommendation:
        'Define og:title, og:description, og:image, and og:url meta tags inside <head>.',
      source: 'cheerio',
      evidence: emptyEvidence({
        selector: 'meta[property^="og:"]',
        url: safePageUrl,
        value: `${openGraphTagsCount} OG tag(s) present; missing ${missingCoreOg.join(', ')}`,
        expected: 'og:title, og:description, og:image present',
      }),
    });
  }

  if (!hasTwitterCard) {
    addFinding(0, {
      category: 'seo',
      severity: 'info',
      ruleId: 'seo-missing-twitter-card',
      title: 'Twitter Card meta tag not declared',
      description: 'No <meta name="twitter:card"> tag was found.',
      impact: 'Links shared on X/Twitter may fall back to plain links instead of rich cards.',
      recommendation:
        'Add <meta name="twitter:card" content="summary_large_image"> for richer link previews.',
      source: 'cheerio',
      evidence: emptyEvidence({
        selector: 'meta[name="twitter:card"]',
        url: safePageUrl,
        value: 'Missing',
        expected: 'summary or summary_large_image',
      }),
    });
  }

  // 11. Structured data (JSON-LD parse validity)
  let structuredDataCount = 0;
  let structuredDataInvalidCount = 0;
  let firstInvalidSnippet: string | null = null;

  $('script').each((_, el) => {
    const type = $(el).attr('type')?.toLowerCase().split(';')[0]?.trim();
    if (type !== 'application/ld+json') return;
    structuredDataCount += 1;
    const body = $(el).text().trim();
    if (!body) {
      structuredDataInvalidCount += 1;
      if (!firstInvalidSnippet) firstInvalidSnippet = '<empty JSON-LD script>';
      return;
    }
    try {
      const parsed: unknown = JSON.parse(body);
      const isValidObject =
        typeof parsed === 'object' &&
        parsed !== null &&
        (!Array.isArray(parsed) ||
          (parsed.length > 0 &&
            parsed.every(
              (item) => typeof item === 'object' && item !== null && !Array.isArray(item),
            )));
      if (!isValidObject) {
        structuredDataInvalidCount += 1;
        if (!firstInvalidSnippet) firstInvalidSnippet = truncate(body, 140);
      }
    } catch {
      structuredDataInvalidCount += 1;
      if (!firstInvalidSnippet) firstInvalidSnippet = truncate(body, 140);
    }
  });

  if (structuredDataInvalidCount > 0) {
    addFinding(10, {
      category: 'seo',
      severity: 'medium',
      ruleId: 'seo-invalid-structured-data',
      title: 'Invalid JSON-LD structured data',
      description: `${structuredDataInvalidCount} of ${structuredDataCount} application/ld+json block(s) failed JSON parsing.`,
      impact: 'Malformed structured data prevents eligibility for rich search results.',
      recommendation:
        'Validate every JSON-LD block for valid JSON syntax and schema.org required properties.',
      source: 'cheerio',
      evidence: emptyEvidence({
        selector: 'script[type="application/ld+json"]',
        snippet: firstInvalidSnippet,
        url: safePageUrl,
        value: `${structuredDataInvalidCount} invalid block(s)`,
        expected: 'Valid JSON-LD syntax',
      }),
    });
  }

  const score = Math.max(0, Math.min(100, 100 - deductions));

  return {
    score,
    metrics: {
      title,
      titleLength,
      metaDescription,
      metaDescriptionLength,
      canonicalUrl,
      canonicalMatchesPage,
      metaRobots,
      xRobotsTag,
      isIndexable,
      htmlLang,
      hasViewportMeta,
      h1Count,
      headingCount,
      skippedHeadingLevels,
      imageCount,
      imagesMissingAlt,
      internalLinkCount,
      externalLinkCount,
      linksMissingText,
      openGraphTagsCount,
      hasTwitterCard,
      structuredDataCount,
      structuredDataInvalidCount,
      source: 'cheerio',
    },
    findings,
  };
}
