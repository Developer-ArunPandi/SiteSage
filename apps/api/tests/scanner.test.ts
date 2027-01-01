import { spawn, type ChildProcess } from 'node:child_process';
import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import bcrypt from 'bcrypt';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { createApp } from '../src/app.js';
import { connectDatabase, disconnectDatabase } from '../src/config/database.js';
import { loadEnv } from '../src/config/env.js';
import { Audit, User } from '../src/models/index.js';
import { signAccessToken } from '../src/modules/auth/auth.service.js';
import { ScanQueueLimiter } from '../src/modules/scanner/scan-orchestrator.js';
import { SsrfBlockedError } from '../src/modules/scanner/ssrf-guard.js';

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

async function waitForStatus(auditId: string, target: string, timeoutMs = 5000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const doc = await Audit.findById(auditId);
    if (doc && doc.status === target) return doc;
    await new Promise((r) => setTimeout(r, 30));
  }
  throw new Error(`Timed out waiting for audit ${auditId} to reach status "${target}"`);
}

describe('ScanQueueLimiter', () => {
  it('enforces maxConcurrent ceiling', async () => {
    const limiter = new ScanQueueLimiter(2);
    let current = 0;
    let maxSeen = 0;

    const runTask = () =>
      limiter.run(async () => {
        current += 1;
        maxSeen = Math.max(maxSeen, current);
        await new Promise((r) => setTimeout(r, 25));
        current -= 1;
      });

    await Promise.all([runTask(), runTask(), runTask(), runTask(), runTask()]);
    expect(maxSeen).toBeLessThanOrEqual(2);
  });
});

describe.skipIf(!mongodPath)('Secure browser scanning API (live MongoDB)', () => {
  let mongodProc: ChildProcess | null = null;
  let dbPath: string | null = null;
  const env = loadEnv({
    NODE_ENV: 'test',
    API_PREFIX: '/api/v1',
    JWT_ACCESS_SECRET: 'test-access-secret-value-at-least-32-chars-long',
    JWT_REFRESH_SECRET: 'test-refresh-secret-value-at-least-32-chars-long',
    RATE_LIMIT_MAX_REQUESTS: '500',
    AUDIT_SUBMIT_RATE_LIMIT_MAX_REQUESTS: '50',
  });

  let userAToken = '';
  let userAId = '';
  let userBToken = '';

  beforeAll(async () => {
    if (!mongodPath) return;
    const port = await getFreePort();
    dbPath = mkdtempSync(join(tmpdir(), 'sitesage-scan-test-'));
    mongodProc = spawn(
      mongodPath,
      ['--dbpath', dbPath, '--port', String(port), '--bind_ip', '127.0.0.1', '--noauth'],
      { stdio: ['ignore', 'pipe', 'pipe'] },
    );
    await waitForMongod(mongodProc);
    await connectDatabase(`mongodb://127.0.0.1:${port}/sitesage_scan_test`);
    await Promise.all([User.syncIndexes(), Audit.syncIndexes()]);
  }, 30_000);

  beforeEach(async () => {
    await Promise.all([User.deleteMany({}), Audit.deleteMany({})]);
    const hash = await bcrypt.hash('Password123', 10);
    const [userA, userB] = await Promise.all([
      User.create({ email: 'a@example.com', name: 'User A', passwordHash: hash }),
      User.create({ email: 'b@example.com', name: 'User B', passwordHash: hash }),
    ]);
    userAId = userA._id.toString();
    userAToken = signAccessToken(env, { id: userAId, role: 'USER' });
    userBToken = signAccessToken(env, { id: userB._id.toString(), role: 'USER' });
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

  it('triggers scan (202), enforces ownership (403), prevents double-scan (409), and saves real scanMeta', async () => {
    const runner = vi.fn().mockImplementation(async () => {
      await new Promise((r) => setTimeout(r, 80));
      return {
        finalUrl: 'https://www.example.com/',
        httpStatus: 200,
        loadTimeMs: 412,
        pageTitle: 'Example Domain',
        redirectCount: 1,
        viewportsTested: ['1440x900'],
        blockedRequestCount: 0,
        consoleErrorCount: 0,
      };
    });

    const app = createApp(env, { scannerOptions: { runner } });
    const createRes = await request(app)
      .post('/api/v1/audits')
      .set('Authorization', `Bearer ${userAToken}`)
      .send({ url: 'https://example.com' });
    const auditId = createRes.body.data.audit.id as string;

    // Unauthenticated & non-owner blocked
    expect((await request(app).post(`/api/v1/audits/${auditId}/scan`)).status).toBe(401);
    expect(
      (
        await request(app)
          .post(`/api/v1/audits/${auditId}/scan`)
          .set('Authorization', `Bearer ${userBToken}`)
      ).status,
    ).toBe(403);

    // Owner starts scan -> 202 running
    const startRes = await request(app)
      .post(`/api/v1/audits/${auditId}/scan`)
      .set('Authorization', `Bearer ${userAToken}`);
    expect(startRes.status).toBe(202);
    expect(startRes.body.data.audit.status).toBe('running');

    // Duplicate concurrent scan rejected -> 409
    const dupRes = await request(app)
      .post(`/api/v1/audits/${auditId}/scan`)
      .set('Authorization', `Bearer ${userAToken}`);
    expect(dupRes.status).toBe(409);

    const finished = await waitForStatus(auditId, 'completed');
    expect(finished.scanMeta).toMatchObject({
      finalUrl: 'https://www.example.com/',
      httpStatus: 200,
      loadTimeMs: 412,
      pageTitle: 'Example Domain',
      redirectCount: 1,
      viewportsTested: ['1440x900'],
    });
    // Real analyzer scores stay null until Phases 6-10
    expect(finished.scores.overall).toBeNull();
  });

  it('persists sanitized error message when worker blocks an SSRF destination', async () => {
    const runner = vi
      .fn()
      .mockRejectedValue(
        new SsrfBlockedError('Hostname resolves to a blocked private or internal IP address.'),
      );
    const app = createApp(env, { scannerOptions: { runner } });

    const createRes = await request(app)
      .post('/api/v1/audits')
      .set('Authorization', `Bearer ${userAToken}`)
      .send({ url: 'https://rebind.example.com' });
    const auditId = createRes.body.data.audit.id as string;

    const startRes = await request(app)
      .post(`/api/v1/audits/${auditId}/scan`)
      .set('Authorization', `Bearer ${userAToken}`);
    expect(startRes.status).toBe(202);

    const failed = await waitForStatus(auditId, 'failed');
    expect(failed.errorMessage).toBe(
      'Hostname resolves to a blocked private or internal IP address.',
    );
  });
});
