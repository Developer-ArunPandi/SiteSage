import { spawn, type ChildProcess } from 'node:child_process';
import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import bcrypt from 'bcrypt';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import { connectDatabase, disconnectDatabase } from '../src/config/database.js';
import { loadEnv } from '../src/config/env.js';
import { Audit, AuditFinding, User } from '../src/models/index.js';
import { signAccessToken } from '../src/modules/auth/auth.service.js';

const MONGOD_CANDIDATES = [
  'C:\\Program Files\\MongoDB\\Server\\8.0\\bin\\mongod.exe',
  'C:\\Program Files\\MongoDB\\Server\\7.0\\bin\\mongod.exe',
];
const mongodPath = MONGOD_CANDIDATES.find((candidate) => existsSync(candidate));

async function getFreePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const server = createServer();
    server.listen(0, '127.0.0.1', () => {
      const address = server.address();
      if (!address || typeof address === 'string') {
        server.close();
        reject(new Error('Failed to allocate ephemeral port'));
        return;
      }
      const { port } = address;
      server.close(() => resolve(port));
    });
    server.on('error', reject);
  });
}

async function waitForMongod(proc: ChildProcess, timeoutMs = 15_000): Promise<void> {
  return new Promise((resolve, reject) => {
    let settled = false;
    const timer = setTimeout(() => {
      if (!settled) {
        settled = true;
        reject(new Error('Timed out waiting for ephemeral mongod startup'));
      }
    }, timeoutMs);
    const onData = (chunk: Buffer) => {
      if (!settled && chunk.toString().includes('Waiting for connections')) {
        settled = true;
        clearTimeout(timer);
        resolve();
      }
    };
    proc.stdout?.on('data', onData);
    proc.stderr?.on('data', onData);
    proc.once('exit', (code) => {
      if (!settled) {
        settled = true;
        clearTimeout(timer);
        reject(new Error(`mongod exited prematurely with code ${code ?? 'unknown'}`));
      }
    });
  });
}

describe.skipIf(!mongodPath)('Audits API end-to-end (live MongoDB)', () => {
  let mongodProc: ChildProcess | null = null;
  let dbPath: string | null = null;
  const env = loadEnv({
    NODE_ENV: 'test',
    API_PREFIX: '/api/v1',
    JWT_ACCESS_SECRET: 'test-access-secret-value-at-least-32-chars-long',
    JWT_REFRESH_SECRET: 'test-refresh-secret-value-at-least-32-chars-long',
    BCRYPT_ROUNDS: '10',
    RATE_LIMIT_MAX_REQUESTS: '500',
    AUDIT_SUBMIT_RATE_LIMIT_MAX_REQUESTS: '50',
  });
  const app = createApp(env);

  let userAToken = '';
  let userAId = '';
  let userBToken = '';
  let adminToken = '';

  beforeAll(async () => {
    if (!mongodPath) return;
    const port = await getFreePort();
    dbPath = mkdtempSync(join(tmpdir(), 'sitesage-audits-test-'));
    mongodProc = spawn(
      mongodPath,
      ['--dbpath', dbPath, '--port', String(port), '--bind_ip', '127.0.0.1', '--noauth'],
      { stdio: ['ignore', 'pipe', 'pipe'] },
    );
    await waitForMongod(mongodProc);
    await connectDatabase(`mongodb://127.0.0.1:${port}/sitesage_audits_test`);
    await Promise.all([User.syncIndexes(), Audit.syncIndexes(), AuditFinding.syncIndexes()]);
  }, 30_000);

  beforeEach(async () => {
    await Promise.all([User.deleteMany({}), Audit.deleteMany({}), AuditFinding.deleteMany({})]);
    const hash = await bcrypt.hash('Password123', 10);
    const [userA, userB, admin] = await Promise.all([
      User.create({ email: 'a@example.com', name: 'User A', passwordHash: hash, role: 'USER' }),
      User.create({ email: 'b@example.com', name: 'User B', passwordHash: hash, role: 'USER' }),
      User.create({ email: 'admin@example.com', name: 'Admin', passwordHash: hash, role: 'ADMIN' }),
    ]);
    userAId = userA._id.toString();
    userAToken = signAccessToken(env, { id: userAId, role: 'USER' });
    userBToken = signAccessToken(env, { id: userB._id.toString(), role: 'USER' });
    adminToken = signAccessToken(env, { id: admin._id.toString(), role: 'ADMIN' });
  });

  afterAll(async () => {
    await disconnectDatabase();
    if (mongodProc && !mongodProc.killed) {
      mongodProc.kill('SIGTERM');
      await new Promise((resolve) => mongodProc?.once('exit', resolve));
    }
    if (dbPath) {
      rmSync(dbPath, { recursive: true, force: true });
    }
  }, 15_000);

  it('requires authentication on all audit endpoints', async () => {
    expect((await request(app).get('/api/v1/audits')).status).toBe(401);
    expect((await request(app).get('/api/v1/audits/stats')).status).toBe(401);
    expect(
      (await request(app).post('/api/v1/audits').send({ url: 'https://example.com' })).status,
    ).toBe(401);
    expect((await request(app).get('/api/v1/audits/507f1f77bcf86cd799439011')).status).toBe(401);
    expect((await request(app).delete('/api/v1/audits/507f1f77bcf86cd799439011')).status).toBe(401);
  });

  it('rejects invalid and SSRF-obvious URLs on submission', async () => {
    const blocked = [
      'not-a-url',
      'javascript:alert(1)',
      'http://localhost:3000',
      'http://127.0.0.1/secret',
      'http://169.254.169.254/latest/meta-data/',
      'http://10.0.0.1',
      'http://192.168.1.5',
      'https://user:pass@example.com',
    ];
    for (const url of blocked) {
      const res = await request(app)
        .post('/api/v1/audits')
        .set('Authorization', `Bearer ${userAToken}`)
        .send({ url });
      expect(res.status, url).toBe(400);
      expect(res.body.error.code).toBe('VALIDATION_ERROR');
    }
  });

  it('creates normalized queued audits with null scores and ignores spoofed owner/status/scores', async () => {
    const res = await request(app)
      .post('/api/v1/audits')
      .set('Authorization', `Bearer ${userAToken}`)
      .send({
        url: 'HTTPS://Example.COM:443/pricing?plan=pro#top',
        userId: '507f1f77bcf86cd799439099',
        status: 'completed',
        scores: { overall: 100 },
      });

    expect(res.status).toBe(201);
    expect(res.body.data.audit).toMatchObject({
      userId: userAId,
      normalizedUrl: 'https://example.com/pricing?plan=pro',
      hostname: 'example.com',
      status: 'queued',
      scores: {
        overall: null,
        performance: null,
        seo: null,
        accessibility: null,
        responsive: null,
        technical: null,
      },
    });
  });

  it('isolates audit listing, supports filters/search/stats, enforces ownership, and cascades delete', async () => {
    const a1 = await request(app)
      .post('/api/v1/audits')
      .set('Authorization', `Bearer ${userAToken}`)
      .send({ url: 'https://alpha.example.com' });
    await request(app)
      .post('/api/v1/audits')
      .set('Authorization', `Bearer ${userAToken}`)
      .send({ url: 'https://beta.example.com' });
    await request(app)
      .post('/api/v1/audits')
      .set('Authorization', `Bearer ${userBToken}`)
      .send({ url: 'https://other.example.com' });

    const auditA1Id = a1.body.data.audit.id as string;

    // Seed a finding attached to auditA1 to confirm cascade delete
    await AuditFinding.create({
      auditId: auditA1Id,
      userId: userAId,
      category: 'seo',
      severity: 'low',
      ruleId: 'canonical',
      title: 'Missing canonical link',
      description: 'No canonical link tag found.',
      source: 'cheerio',
    });

    // User A sees only their 2 audits
    const listA = await request(app)
      .get('/api/v1/audits')
      .set('Authorization', `Bearer ${userAToken}`);
    expect(listA.status).toBe(200);
    expect(listA.body.data.pagination.total).toBe(2);

    // Regex metacharacters escaped safely
    const regexSearch = await request(app)
      .get('/api/v1/audits?search=alpha.*')
      .set('Authorization', `Bearer ${userAToken}`);
    expect(regexSearch.body.data.items).toHaveLength(0);

    const searchRes = await request(app)
      .get('/api/v1/audits?search=alpha&status=queued')
      .set('Authorization', `Bearer ${userAToken}`);
    expect(searchRes.body.data.items).toHaveLength(1);

    // Real MongoDB aggregation stats (averageOverallScore null when no completed audits)
    const statsRes = await request(app)
      .get('/api/v1/audits/stats')
      .set('Authorization', `Bearer ${userAToken}`);
    expect(statsRes.status).toBe(200);
    expect(statsRes.body.data).toEqual({
      totalAudits: 2,
      queued: 2,
      running: 0,
      completed: 0,
      failed: 0,
      averageOverallScore: null,
    });

    // User B blocked from reading or deleting User A's audit
    expect(
      (
        await request(app)
          .get(`/api/v1/audits/${auditA1Id}`)
          .set('Authorization', `Bearer ${userBToken}`)
      ).status,
    ).toBe(403);
    expect(
      (
        await request(app)
          .delete(`/api/v1/audits/${auditA1Id}`)
          .set('Authorization', `Bearer ${userBToken}`)
      ).status,
    ).toBe(403);

    // ADMIN can inspect User A's audit
    expect(
      (
        await request(app)
          .get(`/api/v1/audits/${auditA1Id}`)
          .set('Authorization', `Bearer ${adminToken}`)
      ).status,
    ).toBe(200);

    // Invalid ID -> 400; missing ID -> 404
    expect(
      (
        await request(app)
          .get('/api/v1/audits/not-an-id')
          .set('Authorization', `Bearer ${userAToken}`)
      ).status,
    ).toBe(400);
    expect(
      (
        await request(app)
          .get('/api/v1/audits/507f1f77bcf86cd799439099')
          .set('Authorization', `Bearer ${userAToken}`)
      ).status,
    ).toBe(404);

    // Owner deletes audit -> removes associated AuditFindings too
    const delRes = await request(app)
      .delete(`/api/v1/audits/${auditA1Id}`)
      .set('Authorization', `Bearer ${userAToken}`);
    expect(delRes.status).toBe(200);
    expect(await AuditFinding.countDocuments({ auditId: auditA1Id })).toBe(0);
    expect(await Audit.findById(auditA1Id)).toBeNull();
  });

  it('enforces dedicated submit rate limiter on POST /api/v1/audits', async () => {
    const strictEnv = loadEnv({
      NODE_ENV: 'test',
      JWT_ACCESS_SECRET: 'test-access-secret-value-at-least-32-chars-long',
      JWT_REFRESH_SECRET: 'test-refresh-secret-value-at-least-32-chars-long',
      AUDIT_SUBMIT_RATE_LIMIT_MAX_REQUESTS: '2',
      RATE_LIMIT_MAX_REQUESTS: '100',
    });
    const strictApp = createApp(strictEnv);

    expect(
      (
        await request(strictApp)
          .post('/api/v1/audits')
          .set('Authorization', `Bearer ${userAToken}`)
          .send({ url: 'https://one.example.com' })
      ).status,
    ).toBe(201);
    expect(
      (
        await request(strictApp)
          .post('/api/v1/audits')
          .set('Authorization', `Bearer ${userAToken}`)
          .send({ url: 'https://two.example.com' })
      ).status,
    ).toBe(201);
    const blocked = await request(strictApp)
      .post('/api/v1/audits')
      .set('Authorization', `Bearer ${userAToken}`)
      .send({ url: 'https://three.example.com' });
    expect(blocked.status).toBe(429);
    expect(blocked.body.error.code).toBe('RATE_LIMIT_EXCEEDED');
  });
});
