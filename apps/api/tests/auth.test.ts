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
import { assertOwnershipOrAdmin } from '../src/middleware/auth.js';
import { RefreshSession, User } from '../src/models/index.js';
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

function extractCookieValue(setCookieHeader: string[] | string | undefined, name: string) {
  const list = Array.isArray(setCookieHeader)
    ? setCookieHeader
    : setCookieHeader
      ? [setCookieHeader]
      : [];
  const entry = list.find((item) => item.startsWith(`${name}=`));
  if (!entry) return undefined;
  return entry.split(';')[0]?.slice(name.length + 1);
}

describe('Auth env validation & ownership helper', () => {
  it('requires distinct >=32 char JWT secrets in production', () => {
    expect(() =>
      loadEnv({
        NODE_ENV: 'production',
        MONGODB_URI: 'mongodb://127.0.0.1:27017/sitesage',
      }),
    ).toThrow(/JWT_ACCESS_SECRET/);

    expect(() =>
      loadEnv({
        NODE_ENV: 'production',
        MONGODB_URI: 'mongodb://127.0.0.1:27017/sitesage',
        JWT_ACCESS_SECRET: 'short',
        JWT_REFRESH_SECRET: 'short2',
      }),
    ).toThrow(/JWT_ACCESS_SECRET/);

    const sameSecret = 'a'.repeat(40);
    expect(() =>
      loadEnv({
        NODE_ENV: 'production',
        MONGODB_URI: 'mongodb://127.0.0.1:27017/sitesage',
        JWT_ACCESS_SECRET: sameSecret,
        JWT_REFRESH_SECRET: sameSecret,
      }),
    ).toThrow(/distinct/);
  });

  it('enforces ownership or ADMIN role via assertOwnershipOrAdmin', () => {
    expect(() =>
      assertOwnershipOrAdmin('user-1', { id: 'user-1', email: 'a@b.com', name: 'A', role: 'USER' }),
    ).not.toThrow();

    expect(() =>
      assertOwnershipOrAdmin('user-1', {
        id: 'admin-1',
        email: 'a@b.com',
        name: 'A',
        role: 'ADMIN',
      }),
    ).not.toThrow();

    expect(() =>
      assertOwnershipOrAdmin('user-1', { id: 'user-2', email: 'a@b.com', name: 'A', role: 'USER' }),
    ).toThrow(/permission/);
  });
});

describe.skipIf(!mongodPath)('Authentication & RBAC end-to-end (live MongoDB)', () => {
  let mongodProc: ChildProcess | null = null;
  let dbPath: string | null = null;
  const env = loadEnv({
    NODE_ENV: 'test',
    API_PREFIX: '/api/v1',
    JWT_ACCESS_SECRET: 'test-access-secret-value-at-least-32-chars-long',
    JWT_REFRESH_SECRET: 'test-refresh-secret-value-at-least-32-chars-long',
    BCRYPT_ROUNDS: '10',
    RATE_LIMIT_MAX_REQUESTS: '500',
    AUTH_RATE_LIMIT_MAX_REQUESTS: '50',
  });
  const app = createApp(env);

  beforeAll(async () => {
    if (!mongodPath) return;
    const port = await getFreePort();
    dbPath = mkdtempSync(join(tmpdir(), 'sitesage-auth-test-'));
    mongodProc = spawn(
      mongodPath,
      ['--dbpath', dbPath, '--port', String(port), '--bind_ip', '127.0.0.1', '--noauth'],
      { stdio: ['ignore', 'pipe', 'pipe'] },
    );
    await waitForMongod(mongodProc);
    await connectDatabase(`mongodb://127.0.0.1:${port}/sitesage_auth_test`);
    await Promise.all([User.syncIndexes(), RefreshSession.syncIndexes()]);
  }, 30_000);

  beforeEach(async () => {
    await Promise.all([User.deleteMany({}), RefreshSession.deleteMany({})]);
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

  it('registers with bcrypt hash, sets HttpOnly cookies, and prevents role escalation', async () => {
    const res = await request(app).post('/api/v1/auth/register').send({
      name: 'Alice Dev',
      email: 'ALICE@Example.com',
      password: 'Password123',
      role: 'ADMIN', // Attempted escalation must be ignored!
    });

    expect(res.status).toBe(201);
    expect(res.body.data.user.email).toBe('alice@example.com');
    expect(res.body.data.user.role).toBe('USER');
    expect(res.body.data.user.passwordHash).toBeUndefined();

    const rawSetCookie = res.headers['set-cookie'];
    const setCookies = Array.isArray(rawSetCookie)
      ? rawSetCookie
      : rawSetCookie
        ? [rawSetCookie]
        : [];
    expect(setCookies.some((c) => c.startsWith('ss_access=') && c.includes('HttpOnly'))).toBe(true);
    expect(setCookies.some((c) => c.startsWith('ss_refresh=') && c.includes('HttpOnly'))).toBe(
      true,
    );

    const dbUser = await User.findOne({ email: 'alice@example.com' }).select('+passwordHash');
    expect(dbUser?.role).toBe('USER');
    expect(dbUser?.passwordHash).not.toBe('Password123');
    expect(await bcrypt.compare('Password123', dbUser!.passwordHash)).toBe(true);

    // Duplicate email rejected with 409
    const dupRes = await request(app).post('/api/v1/auth/register').send({
      name: 'Alice Clone',
      email: 'alice@example.com',
      password: 'Password123',
    });
    expect(dupRes.status).toBe(409);
    expect(dupRes.body.error.code).toBe('CONFLICT');
  });

  it('logs in, checks /me with cookie or Bearer token, and rejects invalid credentials', async () => {
    await request(app).post('/api/v1/auth/register').send({
      name: 'Bob User',
      email: 'bob@example.com',
      password: 'Password123',
    });

    const badPass = await request(app).post('/api/v1/auth/login').send({
      email: 'bob@example.com',
      password: 'WrongPassword1',
    });
    expect(badPass.status).toBe(401);

    const unknownUser = await request(app).post('/api/v1/auth/login').send({
      email: 'nobody@example.com',
      password: 'Password123',
    });
    expect(unknownUser.status).toBe(401);

    const unauthMe = await request(app).get('/api/v1/auth/me');
    expect(unauthMe.status).toBe(401);

    const loginRes = await request(app).post('/api/v1/auth/login').send({
      email: 'bob@example.com',
      password: 'Password123',
    });
    expect(loginRes.status).toBe(200);
    const accessToken = extractCookieValue(loginRes.headers['set-cookie'], 'ss_access');

    const meCookie = await request(app)
      .get('/api/v1/auth/me')
      .set('Cookie', [`ss_access=${accessToken}`]);
    expect(meCookie.status).toBe(200);
    expect(meCookie.body.data.user.email).toBe('bob@example.com');

    const meBearer = await request(app)
      .get('/api/v1/auth/me')
      .set('Authorization', `Bearer ${accessToken}`);
    expect(meBearer.status).toBe(200);
  });

  it('rotates refresh tokens and revokes the session family on reuse', async () => {
    const regRes = await request(app).post('/api/v1/auth/register').send({
      name: 'Carol User',
      email: 'carol@example.com',
      password: 'Password123',
    });
    const refresh1 = extractCookieValue(regRes.headers['set-cookie'], 'ss_refresh');
    expect(refresh1).toBeTruthy();

    const refreshRes1 = await request(app)
      .post('/api/v1/auth/refresh')
      .set('Cookie', [`ss_refresh=${refresh1}`]);
    expect(refreshRes1.status).toBe(200);
    const refresh2 = extractCookieValue(refreshRes1.headers['set-cookie'], 'ss_refresh');
    expect(refresh2).toBeTruthy();
    expect(refresh2).not.toBe(refresh1);

    // Reusing old refresh1 triggers family revocation!
    const reuseRes = await request(app)
      .post('/api/v1/auth/refresh')
      .set('Cookie', [`ss_refresh=${refresh1}`]);
    expect(reuseRes.status).toBe(401);

    // Even the newer refresh2 from the same compromised family is now revoked!
    const followUpRes = await request(app)
      .post('/api/v1/auth/refresh')
      .set('Cookie', [`ss_refresh=${refresh2}`]);
    expect(followUpRes.status).toBe(401);
  });

  it('prevents concurrent TOCTOU double-rotation of the same refresh token', async () => {
    const regRes = await request(app).post('/api/v1/auth/register').send({
      name: 'Race User',
      email: 'race@example.com',
      password: 'Password123',
    });
    const refresh1 = extractCookieValue(regRes.headers['set-cookie'], 'ss_refresh');

    const [r1, r2] = await Promise.all([
      request(app)
        .post('/api/v1/auth/refresh')
        .set('Cookie', [`ss_refresh=${refresh1}`]),
      request(app)
        .post('/api/v1/auth/refresh')
        .set('Cookie', [`ss_refresh=${refresh1}`]),
    ]);

    const statuses = [r1.status, r2.status].sort((a, b) => a - b);
    expect(statuses).toEqual([200, 401]);
  });

  it('returns 401 (not 400 CastError) for JWT containing invalid ObjectId sub', async () => {
    const badSubToken = signAccessToken(env, { id: 'not-an-object-id', role: 'USER' });
    const res = await request(app)
      .get('/api/v1/auth/me')
      .set('Authorization', `Bearer ${badSubToken}`);
    expect(res.status).toBe(401);
    expect(res.body.error.code).toBe('UNAUTHORIZED');
  });

  it('revokes sessions on logout and logout-all', async () => {
    const regRes = await request(app).post('/api/v1/auth/register').send({
      name: 'Dan User',
      email: 'dan@example.com',
      password: 'Password123',
    });
    const refresh1 = extractCookieValue(regRes.headers['set-cookie'], 'ss_refresh');
    const access1 = extractCookieValue(regRes.headers['set-cookie'], 'ss_access');

    const logoutRes = await request(app)
      .post('/api/v1/auth/logout')
      .set('Cookie', [`ss_refresh=${refresh1}`]);
    expect(logoutRes.status).toBe(200);

    const refreshAfterLogout = await request(app)
      .post('/api/v1/auth/refresh')
      .set('Cookie', [`ss_refresh=${refresh1}`]);
    expect(refreshAfterLogout.status).toBe(401);

    const login2 = await request(app).post('/api/v1/auth/login').send({
      email: 'dan@example.com',
      password: 'Password123',
    });
    const refresh2 = extractCookieValue(login2.headers['set-cookie'], 'ss_refresh');

    const logoutAllRes = await request(app)
      .post('/api/v1/auth/logout-all')
      .set('Cookie', [`ss_access=${access1}`]);
    expect(logoutAllRes.status).toBe(200);

    const afterAll = await request(app)
      .post('/api/v1/auth/refresh')
      .set('Cookie', [`ss_refresh=${refresh2}`]);
    expect(afterAll.status).toBe(401);
  });

  it('enforces RBAC on admin routes, blocks self-lockout, and revokes deactivated user sessions', async () => {
    const userRes = await request(app).post('/api/v1/auth/register').send({
      name: 'Eve Member',
      email: 'eve@example.com',
      password: 'Password123',
    });
    const userId = userRes.body.data.user.id as string;
    const userAccess = extractCookieValue(userRes.headers['set-cookie'], 'ss_access');
    const userRefresh = extractCookieValue(userRes.headers['set-cookie'], 'ss_refresh');

    // Standard USER blocked from admin endpoints
    expect(
      (
        await request(app)
          .get('/api/v1/admin/users')
          .set('Cookie', [`ss_access=${userAccess}`])
      ).status,
    ).toBe(403);
    expect(
      (
        await request(app)
          .patch(`/api/v1/admin/users/${userId}/role`)
          .set('Cookie', [`ss_access=${userAccess}`])
          .send({ role: 'ADMIN' })
      ).status,
    ).toBe(403);

    // Seed an ADMIN directly in DB (never via public register)
    const adminPasswordHash = await bcrypt.hash('AdminPass123', env.BCRYPT_ROUNDS);
    const admin = await User.create({
      name: 'Site Admin',
      email: 'admin@example.com',
      passwordHash: adminPasswordHash,
      role: 'ADMIN',
    });
    const adminToken = signAccessToken(env, { id: admin._id.toString(), role: 'ADMIN' });

    const listRes = await request(app)
      .get('/api/v1/admin/users?search=eve.*')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(listRes.status).toBe(200);
    // Regex special chars escaped safely (no unintended wildcard match)
    expect(listRes.body.data.items).toHaveLength(0);

    const searchRes = await request(app)
      .get('/api/v1/admin/users?search=eve')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(searchRes.status).toBe(200);
    expect(searchRes.body.data.items).toHaveLength(1);

    // Admin self-demotion & self-deactivation blocked
    expect(
      (
        await request(app)
          .patch(`/api/v1/admin/users/${admin._id.toString()}/role`)
          .set('Authorization', `Bearer ${adminToken}`)
          .send({ role: 'USER' })
      ).status,
    ).toBe(400);
    expect(
      (
        await request(app)
          .patch(`/api/v1/admin/users/${admin._id.toString()}/status`)
          .set('Authorization', `Bearer ${adminToken}`)
          .send({ isActive: false })
      ).status,
    ).toBe(400);

    // Admin deactivates Eve -> revokes Eve's active refresh session & blocks /me
    const deactivateRes = await request(app)
      .patch(`/api/v1/admin/users/${userId}/status`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ isActive: false });
    expect(deactivateRes.status).toBe(200);
    expect(deactivateRes.body.data.user.isActive).toBe(false);

    expect(
      (
        await request(app)
          .get('/api/v1/auth/me')
          .set('Cookie', [`ss_access=${userAccess}`])
      ).status,
    ).toBe(401);
    expect(
      (
        await request(app)
          .post('/api/v1/auth/refresh')
          .set('Cookie', [`ss_refresh=${userRefresh}`])
      ).status,
    ).toBe(401);
  });

  it('enforces stricter dedicated rate limit on auth routes', async () => {
    const strictEnv = loadEnv({
      NODE_ENV: 'test',
      AUTH_RATE_LIMIT_MAX_REQUESTS: '2',
      RATE_LIMIT_MAX_REQUESTS: '100',
    });
    const strictApp = createApp(strictEnv);

    expect((await request(strictApp).post('/api/v1/auth/login').send({})).status).toBe(400);
    expect((await request(strictApp).post('/api/v1/auth/login').send({})).status).toBe(400);
    const blocked = await request(strictApp).post('/api/v1/auth/login').send({});
    expect(blocked.status).toBe(429);
    expect(blocked.body.error.code).toBe('RATE_LIMIT_EXCEEDED');
  });
});
