import { spawn, type ChildProcess } from 'node:child_process';
import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createServer } from 'node:net';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { connectDatabase, disconnectDatabase, pingDatabase } from '../src/config/database.js';
import { Audit, AuditFinding, User } from '../src/models/index.js';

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
      const text = chunk.toString();
      if (!settled && text.includes('Waiting for connections')) {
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

describe.skipIf(!mongodPath)('MongoDB live integration', () => {
  let mongodProc: ChildProcess | null = null;
  let dbPath: string | null = null;

  beforeAll(async () => {
    if (!mongodPath) return;

    const port = await getFreePort();
    dbPath = mkdtempSync(join(tmpdir(), 'sitesage-mongo-test-'));

    mongodProc = spawn(
      mongodPath,
      ['--dbpath', dbPath, '--port', String(port), '--bind_ip', '127.0.0.1', '--noauth'],
      { stdio: ['ignore', 'pipe', 'pipe'] },
    );

    await waitForMongod(mongodProc);
    await connectDatabase(`mongodb://127.0.0.1:${port}/sitesage_test`);
    await Promise.all([User.syncIndexes(), Audit.syncIndexes(), AuditFinding.syncIndexes()]);
  }, 30_000);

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

  it('pings MongoDB successfully and persists Users, Audits, and AuditFindings with ownership', async () => {
    expect(await pingDatabase()).toBe(true);

    const user = await User.create({
      email: 'owner@example.com',
      passwordHash: '$2b$12$examplehashedpasswordvalue123456',
      name: 'Owner User',
    });

    const loaded = await User.findById(user._id);
    expect(loaded).not.toBeNull();
    expect(loaded?.passwordHash).toBeUndefined();

    // Unique email index enforcement
    await expect(
      User.create({
        email: 'owner@example.com',
        passwordHash: '$2b$12$anotherhashedpasswordvalue123456',
        name: 'Duplicate User',
      }),
    ).rejects.toMatchObject({ code: 11000 });

    const audit = await Audit.create({
      userId: user._id,
      targetUrl: 'https://example.com',
      normalizedUrl: 'https://example.com/',
      hostname: 'example.com',
    });
    expect(audit.status).toBe('queued');
    expect(audit.scores.overall).toBeNull();

    const finding = await AuditFinding.create({
      auditId: audit._id,
      userId: user._id,
      category: 'seo',
      severity: 'medium',
      ruleId: 'meta-description',
      title: 'Missing meta description',
      description: 'Document does not include a meta description tag.',
      source: 'cheerio',
      evidence: { selector: 'head' },
    });

    const ownedFindings = await AuditFinding.find({ userId: user._id, auditId: audit._id });
    expect(ownedFindings).toHaveLength(1);
    expect(ownedFindings[0]?._id.toString()).toBe(finding._id.toString());

    const wrongOwner = await AuditFinding.find({
      userId: user._id,
      auditId: audit._id,
      category: 'performance',
    });
    expect(wrongOwner).toHaveLength(0);
  });
});
