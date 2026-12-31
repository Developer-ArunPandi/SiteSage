import express from 'express';
import mongoose from 'mongoose';
import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { z, ZodError } from 'zod';
import { createApp, createErrorHandler } from '../src/app.js';
import { loadEnv } from '../src/config/env.js';
import { AppError } from '../src/lib/errors.js';
import { validateRequest } from '../src/middleware/validate.js';

describe('API foundation (Phase 2)', () => {
  const baseEnv = loadEnv({
    NODE_ENV: 'test',
    API_PORT: '4000',
    API_PREFIX: '/api/v1',
    CORS_ORIGIN: 'http://localhost:5173,https://app.sitesage.dev',
    RATE_LIMIT_WINDOW_MS: '60000',
    RATE_LIMIT_MAX_REQUESTS: '100',
  });
  const app = createApp(baseEnv);

  it('returns API metadata under /api/v1', async () => {
    const response = await request(app).get('/api/v1');

    expect(response.status).toBe(200);
    expect(response.body.success).toBe(true);
    expect(response.body.data).toMatchObject({
      name: 'SiteSage API',
      prefix: '/api/v1',
      status: 'operational',
      endpoints: {
        health: '/api/v1/health',
        readiness: '/api/v1/health/ready',
      },
    });
  });

  it('returns service health with security headers, requestId, and database state', async () => {
    const response = await request(app).get('/api/v1/health');

    expect(response.status).toBe(200);
    expect(response.headers['x-powered-by']).toBeUndefined();
    expect(response.headers['x-content-type-options']).toBe('nosniff');
    expect(response.headers['x-frame-options']).toBe('SAMEORIGIN');
    expect(response.headers['content-security-policy']).toBe(
      "default-src 'none';frame-ancestors 'none'",
    );
    expect(response.headers['x-request-id']).toEqual(expect.any(String));
    expect(response.body.success).toBe(true);
    expect(response.body.data).toMatchObject({
      status: 'ok',
      service: 'sitesage-api',
      environment: 'test',
      database: expect.any(String),
    });
    expect(response.body.meta?.requestId).toBe(response.headers['x-request-id']);
  });

  it('preserves safe X-Request-Id headers and replaces unsafe ones', async () => {
    const safeRes = await request(app).get('/api/v1/health').set('X-Request-Id', 'req_12345678');
    expect(safeRes.headers['x-request-id']).toBe('req_12345678');

    const unsafeRes = await request(app).get('/api/v1/health').set('X-Request-Id', 'bad<script>id');
    expect(unsafeRes.headers['x-request-id']).not.toBe('bad<script>id');
    expect(unsafeRes.headers['x-request-id']).toMatch(/^[0-9a-f-]{36}$/);
  });

  it('reports readiness 200 when database ping succeeds and 503 when it fails', async () => {
    const readyApp = createApp(baseEnv, { checkDatabasePing: async () => true });
    const readyRes = await request(readyApp).get('/api/v1/health/ready');
    expect(readyRes.status).toBe(200);
    expect(readyRes.body).toMatchObject({
      success: true,
      data: { status: 'ready', ping: true },
    });

    const unreadyApp = createApp(baseEnv, { checkDatabasePing: async () => false });
    const unreadyRes = await request(unreadyApp).get('/api/v1/health/ready');
    expect(unreadyRes.status).toBe(503);
    expect(unreadyRes.body).toMatchObject({
      success: false,
      error: {
        code: 'SERVICE_UNAVAILABLE',
        details: { status: 'not_ready', ping: false },
      },
    });

    const throwingApp = createApp(baseEnv, {
      checkDatabasePing: async () => {
        throw new Error('ping failed');
      },
    });
    const throwingRes = await request(throwingApp).get('/api/v1/health/ready');
    expect(throwingRes.status).toBe(503);
    expect(throwingRes.body.error.code).toBe('SERVICE_UNAVAILABLE');
  });

  it('enforces strict CORS origin allowlist', async () => {
    const allowedRes = await request(app)
      .get('/api/v1/health')
      .set('Origin', 'http://localhost:5173');
    expect(allowedRes.status).toBe(200);
    expect(allowedRes.headers['access-control-allow-origin']).toBe('http://localhost:5173');
    expect(allowedRes.headers['access-control-allow-credentials']).toBe('true');

    const blockedRes = await request(app)
      .get('/api/v1/health')
      .set('Origin', 'https://evil.example.com');
    expect(blockedRes.status).toBe(403);
    expect(blockedRes.body).toMatchObject({
      success: false,
      error: { code: 'CORS_FORBIDDEN' },
    });
  });

  it('enforces rate limiting with standardized 429 envelope', async () => {
    const limitedEnv = loadEnv({
      NODE_ENV: 'test',
      RATE_LIMIT_WINDOW_MS: '60000',
      RATE_LIMIT_MAX_REQUESTS: '2',
    });
    const limitedApp = createApp(limitedEnv);

    expect((await request(limitedApp).get('/api/v1/health')).status).toBe(200);
    expect((await request(limitedApp).get('/api/v1/health')).status).toBe(200);
    const blocked = await request(limitedApp).get('/api/v1/health');
    expect(blocked.status).toBe(429);
    expect(blocked.body).toMatchObject({
      success: false,
      error: { code: 'RATE_LIMIT_EXCEEDED' },
    });
  });

  it('returns structured 404, 400 malformed JSON, and 413 payload too large envelopes', async () => {
    const notFoundRes = await request(app).get('/api/v1/non-existent');
    expect(notFoundRes.status).toBe(404);
    expect(notFoundRes.body).toMatchObject({ success: false, error: { code: 'NOT_FOUND' } });

    const badJsonRes = await request(app)
      .post('/api/v1/health')
      .set('Content-Type', 'application/json')
      .send('{invalid json');
    expect(badJsonRes.status).toBe(400);
    expect(badJsonRes.body).toMatchObject({ success: false, error: { code: 'INVALID_JSON' } });

    const tooLargeRes = await request(app)
      .post('/api/v1/health')
      .set('Content-Type', 'application/json')
      .send(JSON.stringify({ data: 'a'.repeat(1_100_000) }));
    expect(tooLargeRes.status).toBe(413);
    expect(tooLargeRes.body).toMatchObject({
      success: false,
      error: { code: 'PAYLOAD_TOO_LARGE' },
    });
  });

  it('validates body, params, and query with validateRequest middleware', async () => {
    const testApp = express();
    testApp.use(express.json());
    testApp.post(
      '/items/:id',
      validateRequest({
        params: z.object({ id: z.string().regex(/^[0-9a-f]{24}$/i) }),
        query: z.object({ limit: z.coerce.number().int().min(1).max(50).default(10) }),
        body: z.object({ name: z.string().trim().min(2) }),
      }),
      (req, res) => {
        res.json({ success: true, data: { params: req.params, query: req.query, body: req.body } });
      },
    );
    testApp.use(createErrorHandler({ NODE_ENV: 'test' }));

    const badRes = await request(testApp).post('/items/bad-id?limit=999').send({ name: 'a' });
    expect(badRes.status).toBe(400);
    expect(badRes.body.error.code).toBe('VALIDATION_ERROR');
    expect(badRes.body.error.details).toHaveLength(3);

    const okRes = await request(testApp)
      .post('/items/507f1f77bcf86cd799439011?limit=5')
      .send({ name: '  SiteSage  ' });
    expect(okRes.status).toBe(200);
    expect(okRes.body.data).toEqual({
      params: { id: '507f1f77bcf86cd799439011' },
      query: { limit: 5 },
      body: { name: 'SiteSage' },
    });
  });

  it('maps AppError, ZodError, Mongoose errors, duplicate key, and unknown errors safely', async () => {
    const testApp = express();
    testApp.get('/app-error', () => {
      throw AppError.forbidden('Denied.');
    });
    testApp.get('/zod-error', () => {
      throw new ZodError([{ code: 'custom', path: ['email'], message: 'Invalid email' }]);
    });
    testApp.get('/cast-error', () => {
      throw new mongoose.Error.CastError('ObjectId', 'bad-id', 'id');
    });
    testApp.get('/dup-error', () => {
      const err = new Error('E11000 duplicate key error collection: sitesage.users');
      (err as unknown as { code: number }).code = 11000;
      throw err;
    });
    testApp.get('/boom', () => {
      throw new Error('sensitive internal secret');
    });
    testApp.use(createErrorHandler({ NODE_ENV: 'test' }));

    expect((await request(testApp).get('/app-error')).status).toBe(403);
    expect((await request(testApp).get('/zod-error')).body.error.code).toBe('VALIDATION_ERROR');
    expect((await request(testApp).get('/cast-error')).body.error.code).toBe('INVALID_ID');

    const dupRes = await request(testApp).get('/dup-error');
    expect(dupRes.status).toBe(409);
    expect(dupRes.body.error.code).toBe('CONFLICT');
    expect(JSON.stringify(dupRes.body)).not.toContain('sitesage.users');

    const boomRes = await request(testApp).get('/boom');
    expect(boomRes.status).toBe(500);
    expect(JSON.stringify(boomRes.body)).not.toContain('sensitive internal secret');
  });

  it('validates environment variables strictly including production MONGODB_URI and CORS', () => {
    expect(() => loadEnv({ API_PREFIX: 'api/v1' })).toThrow(/Invalid environment configuration/);
    expect(() => loadEnv({ API_PREFIX: '/api/v1/' })).toThrow(/Invalid environment configuration/);
    expect(() => loadEnv({ API_PREFIX: '/api//v1' })).toThrow(/Invalid environment configuration/);
    expect(() => loadEnv({ API_PORT: '0' })).toThrow(/Invalid environment configuration/);
    expect(() => loadEnv({ API_PORT: '70000' })).toThrow(/Invalid environment configuration/);
    expect(() => loadEnv({ NODE_ENV: 'staging' })).toThrow(/Invalid environment configuration/);
    expect(() => loadEnv({ MONGODB_URI: 'postgres://localhost/db' })).toThrow(
      /Invalid environment configuration/,
    );
    expect(() => loadEnv({ NODE_ENV: 'production' })).toThrow(/MONGODB_URI is required/);
    expect(() => loadEnv({ CORS_ORIGIN: '*' })).toThrow(/CORS_ORIGIN/);
    expect(() => loadEnv({ CORS_ORIGIN: 'https://app.example.com/path' })).toThrow(/CORS_ORIGIN/);
    expect(loadEnv({ TRUST_PROXY: 'true' }).TRUST_PROXY).toBe(true);
  });
});
