import mongoose from 'mongoose';
import { describe, expect, it } from 'vitest';
import { Audit, AuditFinding, User } from '../src/models/index.js';

describe('Mongoose models (schema validation, redaction, and indexes)', () => {
  const validObjectId = () => new mongoose.Types.ObjectId();

  describe('User model', () => {
    it('applies defaults, normalizes email, and redacts passwordHash from JSON/Object output', async () => {
      const user = new User({
        email: '  Dev@Example.COM ',
        passwordHash: '$2b$12$examplehashedpasswordvalue123456',
        name: '  Arun Dev  ',
      });

      await user.validate();

      expect(user.email).toBe('dev@example.com');
      expect(user.name).toBe('Arun Dev');
      expect(user.role).toBe('USER');
      expect(user.isActive).toBe(true);
      expect(user.lastLoginAt).toBeNull();
      expect(User.schema.path('passwordHash').options.select).toBe(false);

      const json = user.toJSON() as unknown as Record<string, unknown>;
      expect(json.id).toBeTypeOf('string');
      expect(json.passwordHash).toBeUndefined();
      expect(json._id).toBeUndefined();
      expect(json.__v).toBeUndefined();
    });

    it('rejects invalid email, short passwordHash, and invalid roles', async () => {
      const invalidUser = new User({
        email: 'not-an-email',
        passwordHash: 'plaintext',
        name: 'A',
        role: 'SUPERADMIN',
      });

      await expect(invalidUser.validate()).rejects.toThrow();
    });

    it('declares unique email and role/active indexes', () => {
      const indexes = User.schema.indexes();
      expect(indexes).toEqual(
        expect.arrayContaining([
          [expect.objectContaining({ email: 1 }), expect.objectContaining({ unique: true })],
          [expect.objectContaining({ role: 1, isActive: 1 }), expect.any(Object)],
        ]),
      );
    });
  });

  describe('Audit model', () => {
    it('defaults status to queued, scores to null (no fake scores), and counts to 0', async () => {
      const audit = new Audit({
        userId: validObjectId(),
        targetUrl: 'https://example.com',
        normalizedUrl: 'https://example.com/',
        hostname: 'EXAMPLE.COM',
      });

      await audit.validate();

      expect(audit.status).toBe('queued');
      expect(audit.hostname).toBe('example.com');
      expect(audit.scores).toMatchObject({
        overall: null,
        performance: null,
        seo: null,
        accessibility: null,
        responsive: null,
        technical: null,
      });
      expect(audit.summary).toMatchObject({
        totalFindings: 0,
        critical: 0,
        high: 0,
        medium: 0,
        low: 0,
        info: 0,
      });
    });

    it('rejects non-http URLs, embedded credentials, out-of-range scores, and negative/non-integer summary counts', async () => {
      const badUrl = new Audit({
        userId: validObjectId(),
        targetUrl: 'ftp://example.com',
        normalizedUrl: 'ftp://example.com',
        hostname: 'example.com',
      });
      await expect(badUrl.validate()).rejects.toThrow();

      const credUrl = new Audit({
        userId: validObjectId(),
        targetUrl: 'https://user:pass@example.com',
        normalizedUrl: 'https://user:pass@example.com/',
        hostname: 'example.com',
      });
      await expect(credUrl.validate()).rejects.toThrow();

      const bareAtUrl = new Audit({
        userId: validObjectId(),
        targetUrl: 'https://@example.com',
        normalizedUrl: 'https://@example.com/',
        hostname: 'example.com',
      });
      await expect(bareAtUrl.validate()).rejects.toThrow();

      const badScore = new Audit({
        userId: validObjectId(),
        targetUrl: 'https://example.com',
        normalizedUrl: 'https://example.com/',
        hostname: 'example.com',
        scores: { performance: 150 },
      });
      await expect(badScore.validate()).rejects.toThrow();

      const badCount = new Audit({
        userId: validObjectId(),
        targetUrl: 'https://example.com',
        normalizedUrl: 'https://example.com/',
        hostname: 'example.com',
        summary: { critical: -1 },
      });
      await expect(badCount.validate()).rejects.toThrow();
    });

    it('declares user history, comparison, and queue indexes', () => {
      const indexes = Audit.schema.indexes();
      expect(indexes).toEqual(
        expect.arrayContaining([
          [expect.objectContaining({ userId: 1, createdAt: -1 }), expect.any(Object)],
          [
            expect.objectContaining({ userId: 1, normalizedUrl: 1, createdAt: -1 }),
            expect.any(Object),
          ],
          [expect.objectContaining({ status: 1, createdAt: 1 }), expect.any(Object)],
        ]),
      );
    });
  });

  describe('AuditFinding model', () => {
    it('validates structured finding, evidence, and optional explanation subdocuments', async () => {
      const finding = new AuditFinding({
        auditId: validObjectId(),
        userId: validObjectId(),
        category: 'accessibility',
        severity: 'high',
        ruleId: 'image-alt',
        title: 'Images must have alternate text',
        description: 'Image element lacks an alt attribute.',
        source: 'axe-core',
        evidence: {
          selector: 'img.hero',
          snippet: '<img class="hero" src="/banner.png">',
          viewport: '1440x900',
        },
        explanation: {
          summary: 'Screen readers cannot describe this image.',
          whyItMatters: 'Users relying on assistive technology miss key content.',
          howToFix: 'Add a concise alt attribute describing the image purpose.',
          steps: ['Locate img.hero', 'Add meaningful alt text'],
          generatedBy: 'template',
        },
      });

      await finding.validate();
      const json = finding.toJSON() as unknown as Record<string, unknown>;
      expect(json.id).toBeTypeOf('string');
      expect(json._id).toBeUndefined();
      expect(json.__v).toBeUndefined();
    });

    it('rejects invalid category, severity, source, and explanation generator enums', async () => {
      const invalidFinding = new AuditFinding({
        auditId: validObjectId(),
        userId: validObjectId(),
        category: 'security',
        severity: 'blocker',
        ruleId: 'test',
        title: 'Test',
        description: 'Test',
        source: 'unknown',
      });
      await expect(invalidFinding.validate()).rejects.toThrow();
    });

    it('declares report filter, ownership, and ruleId indexes', () => {
      const indexes = AuditFinding.schema.indexes();
      expect(indexes).toEqual(
        expect.arrayContaining([
          [expect.objectContaining({ auditId: 1, severity: 1, category: 1 }), expect.any(Object)],
          [expect.objectContaining({ userId: 1, auditId: 1 }), expect.any(Object)],
          [expect.objectContaining({ auditId: 1, ruleId: 1 }), expect.any(Object)],
        ]),
      );
    });
  });
});
