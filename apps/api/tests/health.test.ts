import express from 'express';
import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { createApp, createErrorHandler } from '../src/app.js';
import { loadEnv } from '../src/config/env.js';

describe('API foundation', () => {
  const env = loadEnv({ NODE_ENV: 'test', API_PORT: '4000', API_PREFIX: '/api/v1' });
  const app = createApp(env);

  it('returns service health under /api/v1/health with standard envelope', async () => {
    const response = await request(app).get('/api/v1/health');

    expect(response.status).toBe(200);
    expect(response.headers['x-powered-by']).toBeUndefined();
    expect(response.body.success).toBe(true);
    expect(response.body.data).toMatchObject({
      status: 'ok',
      service: 'sitesage-api',
      environment: 'test',
    });
    expect(response.body.meta?.timestamp).toEqual(expect.any(String));
  });

  it('returns structured 404 envelope for unknown endpoints', async () => {
    const response = await request(app).get('/api/v1/non-existent');

    expect(response.status).toBe(404);
    expect(response.body).toMatchObject({
      success: false,
      error: {
        code: 'NOT_FOUND',
      },
    });
  });

  it('returns structured 400 envelope for malformed JSON', async () => {
    const response = await request(app)
      .post('/api/v1/health')
      .set('Content-Type', 'application/json')
      .send('{invalid json');

    expect(response.status).toBe(400);
    expect(response.body).toMatchObject({
      success: false,
      error: {
        code: 'INVALID_JSON',
      },
    });
  });

  it('returns structured 413 envelope for JSON payloads exceeding 1 MB', async () => {
    const oversizedPayload = JSON.stringify({ data: 'a'.repeat(1_100_000) });
    const response = await request(app)
      .post('/api/v1/health')
      .set('Content-Type', 'application/json')
      .send(oversizedPayload);

    expect(response.status).toBe(413);
    expect(response.body).toMatchObject({
      success: false,
      error: {
        code: 'PAYLOAD_TOO_LARGE',
      },
    });
  });

  it('sanitizes unexpected errors into a generic 500 envelope', async () => {
    const testApp = express();
    testApp.get('/boom', () => {
      throw new Error('sensitive internal detail');
    });
    testApp.use(createErrorHandler({ NODE_ENV: 'test' }));

    const response = await request(testApp).get('/boom');

    expect(response.status).toBe(500);
    expect(response.body).toMatchObject({
      success: false,
      error: {
        code: 'INTERNAL_SERVER_ERROR',
        message: 'An unexpected error occurred.',
      },
    });
    expect(JSON.stringify(response.body)).not.toContain('sensitive internal detail');
  });

  it('rejects invalid API_PREFIX values in loadEnv', () => {
    const invalidPrefixes = [
      'api/v1',
      '/',
      '/api/v1/',
      '/api//v1',
      '/api/v1?debug=1',
      '/api/v1#section',
      '/api v1',
    ];
    for (const prefix of invalidPrefixes) {
      expect(() => loadEnv({ API_PREFIX: prefix })).toThrow(/Invalid environment configuration/);
    }
  });

  it('rejects invalid API_PORT and NODE_ENV values in loadEnv', () => {
    for (const port of ['0', '65536', 'abc', '4000.5', '']) {
      expect(() => loadEnv({ API_PORT: port })).toThrow(/Invalid environment configuration/);
    }
    expect(() => loadEnv({ NODE_ENV: 'staging' })).toThrow(/Invalid environment configuration/);
  });

  it('accepts valid multi-segment API_PREFIX values in loadEnv', () => {
    expect(loadEnv({ API_PREFIX: '/api/v1' }).API_PREFIX).toBe('/api/v1');
    expect(loadEnv({ API_PREFIX: '/v2' }).API_PREFIX).toBe('/v2');
  });
});
