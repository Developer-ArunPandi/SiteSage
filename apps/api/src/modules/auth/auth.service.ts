import { createHash, randomBytes, randomUUID } from 'node:crypto';
import type { AuthUser, LoginInput, RegisterInput, UserRole } from '@sitesage/shared';
import bcrypt from 'bcrypt';
import jwt, { type JwtPayload } from 'jsonwebtoken';
import type { AppEnv } from '../../config/env.js';
import { AppError } from '../../lib/errors.js';
import { RefreshSession, User, type UserDocument } from '../../models/index.js';

export interface AccessTokenPayload extends JwtPayload {
  sub: string;
  role: UserRole;
  type: 'access';
}

export interface RefreshTokenPayload extends JwtPayload {
  sub: string;
  jti: string;
  familyId: string;
  type: 'refresh';
}

export interface IssuedTokens {
  accessToken: string;
  refreshToken: string;
}

export interface SessionContext {
  userAgent?: string | null;
  ipAddress?: string | null;
}

// Lazily computed genuine bcrypt hash per cost factor so unknown-email login
// matches real verification timing (prevents short-circuit timing leaks).
const dummyHashCache = new Map<number, Promise<string>>();

function getDummyPasswordHash(rounds: number): Promise<string> {
  const existing = dummyHashCache.get(rounds);
  if (existing) return existing;
  const created = bcrypt.hash(randomBytes(24).toString('hex'), rounds);
  dummyHashCache.set(rounds, created);
  return created;
}

export function hashToken(rawToken: string): string {
  return createHash('sha256').update(rawToken).digest('hex');
}

export function toAuthUser(user: UserDocument): AuthUser {
  return {
    id: user._id.toString(),
    email: user.email,
    name: user.name,
    role: user.role,
    isActive: user.isActive,
    lastLoginAt: user.lastLoginAt ? user.lastLoginAt.toISOString() : null,
    createdAt: user.createdAt.toISOString(),
    updatedAt: user.updatedAt.toISOString(),
  };
}

export function signAccessToken(
  env: Pick<AppEnv, 'JWT_ACCESS_SECRET' | 'ACCESS_TOKEN_TTL_SECONDS'>,
  user: { id: string; role: UserRole },
): string {
  const payload = { sub: user.id, role: user.role, type: 'access' as const };
  return jwt.sign(payload, env.JWT_ACCESS_SECRET, {
    algorithm: 'HS256',
    expiresIn: env.ACCESS_TOKEN_TTL_SECONDS,
  });
}

export function verifyAccessToken(
  env: Pick<AppEnv, 'JWT_ACCESS_SECRET'>,
  token: string,
): AccessTokenPayload {
  try {
    const decoded = jwt.verify(token, env.JWT_ACCESS_SECRET, { algorithms: ['HS256'] });
    if (
      typeof decoded !== 'object' ||
      decoded === null ||
      decoded.type !== 'access' ||
      typeof decoded.sub !== 'string' ||
      (decoded.role !== 'USER' && decoded.role !== 'ADMIN')
    ) {
      throw AppError.unauthorized('Invalid access token.');
    }
    return decoded as AccessTokenPayload;
  } catch (err) {
    if (err instanceof AppError) throw err;
    throw AppError.unauthorized('Invalid or expired access token.');
  }
}

function signRefreshToken(
  env: Pick<AppEnv, 'JWT_REFRESH_SECRET' | 'REFRESH_TOKEN_TTL_SECONDS'>,
  userId: string,
  familyId: string,
): string {
  const payload = {
    sub: userId,
    jti: randomUUID(),
    familyId,
    type: 'refresh' as const,
  };
  return jwt.sign(payload, env.JWT_REFRESH_SECRET, {
    algorithm: 'HS256',
    expiresIn: env.REFRESH_TOKEN_TTL_SECONDS,
  });
}

function verifyRefreshToken(
  env: Pick<AppEnv, 'JWT_REFRESH_SECRET'>,
  token: string,
): RefreshTokenPayload {
  try {
    const decoded = jwt.verify(token, env.JWT_REFRESH_SECRET, { algorithms: ['HS256'] });
    if (
      typeof decoded !== 'object' ||
      decoded === null ||
      decoded.type !== 'refresh' ||
      typeof decoded.sub !== 'string' ||
      typeof decoded.jti !== 'string' ||
      typeof decoded.familyId !== 'string'
    ) {
      throw AppError.unauthorized('Invalid refresh token.');
    }
    return decoded as RefreshTokenPayload;
  } catch (err) {
    if (err instanceof AppError) throw err;
    throw AppError.unauthorized('Invalid or expired refresh token.');
  }
}

async function createSessionTokens(
  env: AppEnv,
  user: UserDocument,
  familyId: string,
  context: SessionContext,
): Promise<IssuedTokens> {
  const accessToken = signAccessToken(env, { id: user._id.toString(), role: user.role });
  const refreshToken = signRefreshToken(env, user._id.toString(), familyId);
  const tokenHash = hashToken(refreshToken);
  const expiresAt = new Date(Date.now() + env.REFRESH_TOKEN_TTL_SECONDS * 1000);

  await RefreshSession.create({
    userId: user._id,
    tokenHash,
    familyId,
    expiresAt,
    revokedAt: null,
    replacedByHash: null,
    userAgent: context.userAgent ? context.userAgent.slice(0, 512) : null,
    ipAddress: context.ipAddress ? context.ipAddress.slice(0, 64) : null,
  });

  return { accessToken, refreshToken };
}

export async function registerUser(
  env: AppEnv,
  input: RegisterInput,
  context: SessionContext,
): Promise<{ user: AuthUser; tokens: IssuedTokens }> {
  const existing = await User.findOne({ email: input.email }).select('_id').lean();
  if (existing) {
    throw AppError.conflict('An account with this email already exists.');
  }

  const passwordHash = await bcrypt.hash(input.password, env.BCRYPT_ROUNDS);

  // Role is always assigned server-side; never trust role values from requests.
  const user = await User.create({
    email: input.email,
    passwordHash,
    name: input.name,
    role: 'USER',
    isActive: true,
    lastLoginAt: new Date(),
  });

  const tokens = await createSessionTokens(env, user, randomUUID(), context);
  return { user: toAuthUser(user), tokens };
}

export async function loginUser(
  env: AppEnv,
  input: LoginInput,
  context: SessionContext,
): Promise<{ user: AuthUser; tokens: IssuedTokens }> {
  const user = await User.findOne({ email: input.email }).select('+passwordHash');
  if (!user) {
    const dummyHash = await getDummyPasswordHash(env.BCRYPT_ROUNDS);
    await bcrypt.compare(input.password, dummyHash);
    throw AppError.unauthorized('Invalid email or password.');
  }

  const passwordMatches = await bcrypt.compare(input.password, user.passwordHash);
  if (!passwordMatches) {
    throw AppError.unauthorized('Invalid email or password.');
  }

  if (!user.isActive) {
    throw AppError.forbidden('This account has been deactivated.');
  }

  user.lastLoginAt = new Date();
  await user.save();

  const tokens = await createSessionTokens(env, user, randomUUID(), context);
  return { user: toAuthUser(user), tokens };
}

export async function rotateRefreshSession(
  env: AppEnv,
  rawRefreshToken: string,
  context: SessionContext,
): Promise<{ user: AuthUser; tokens: IssuedTokens }> {
  const payload = verifyRefreshToken(env, rawRefreshToken);
  const tokenHash = hashToken(rawRefreshToken);
  const now = new Date();

  // Atomically claim the active session so concurrent refresh requests using
  // the same token cannot both mint new tokens (prevents TOCTOU race).
  const claimed = await RefreshSession.findOneAndUpdate(
    {
      tokenHash,
      revokedAt: null,
      expiresAt: { $gt: now },
    },
    { $set: { revokedAt: now } },
    { returnDocument: 'before' },
  );

  if (!claimed) {
    const existing = await RefreshSession.findOne({ tokenHash });
    if (!existing) {
      throw AppError.unauthorized('Refresh session not found.');
    }

    if (existing.revokedAt !== null) {
      // Token reuse detected: revoke the entire session family immediately.
      await RefreshSession.updateMany(
        { familyId: existing.familyId, revokedAt: null },
        { $set: { revokedAt: now } },
      );
      throw AppError.unauthorized('Refresh token reuse detected. Please sign in again.');
    }

    await RefreshSession.updateOne({ _id: existing._id }, { $set: { revokedAt: now } });
    throw AppError.unauthorized('Refresh session has expired.');
  }

  if (claimed.userId.toString() !== payload.sub) {
    throw AppError.unauthorized('Invalid refresh session.');
  }

  const user = await User.findById(claimed.userId);
  if (!user || !user.isActive) {
    throw AppError.unauthorized('Account is unavailable.');
  }

  const tokens = await createSessionTokens(env, user, claimed.familyId, context);
  await RefreshSession.updateOne(
    { _id: claimed._id },
    { $set: { replacedByHash: hashToken(tokens.refreshToken) } },
  );

  return { user: toAuthUser(user), tokens };
}

export async function revokeRefreshSession(rawRefreshToken: string | undefined): Promise<void> {
  if (!rawRefreshToken) return;
  const tokenHash = hashToken(rawRefreshToken);
  await RefreshSession.updateOne(
    { tokenHash, revokedAt: null },
    { $set: { revokedAt: new Date() } },
  );
}

export async function revokeAllUserSessions(userId: string): Promise<void> {
  await RefreshSession.updateMany({ userId, revokedAt: null }, { $set: { revokedAt: new Date() } });
}
