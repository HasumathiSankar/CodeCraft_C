import crypto from 'crypto';
import { promisify } from 'util';

const scryptAsync = promisify(crypto.scrypt) as (
  password: string,
  salt: string,
  keylen: number
) => Promise<Buffer>;

const SESSION_SECRET =
  process.env.SESSION_SECRET && process.env.SESSION_SECRET.trim().length >= 16
    ? process.env.SESSION_SECRET.trim()
    : crypto.randomBytes(32).toString('hex');

export interface TokenPayload {
  sub: string;
  role: 'student' | 'admin';
  name: string;
  identifier: string;
  iat: number;
  exp: number;
  jti: string;
}

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

export function verifyPassword(password: string, storedHash: string): boolean {
  if (!storedHash || !storedHash.includes(':')) return false;
  const [salt, keyHex] = storedHash.split(':');
  if (!salt || !keyHex) return false;
  try {
    const keyBuf = Buffer.from(keyHex, 'hex');
    const derivedBuf = crypto.scryptSync(password, salt, keyBuf.length);
    return keyBuf.length === derivedBuf.length && crypto.timingSafeEqual(keyBuf, derivedBuf);
  } catch {
    return false;
  }
}

export async function hashPasswordAsync(password: string): Promise<string> {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = await scryptAsync(password, salt, 64);
  return `${salt}:${derived.toString('hex')}`;
}

export async function verifyPasswordAsync(password: string, storedHash: string): Promise<boolean> {
  if (!storedHash || !storedHash.includes(':')) return false;
  const [salt, keyHex] = storedHash.split(':');
  if (!salt || !keyHex) return false;
  try {
    const keyBuf = Buffer.from(keyHex, 'hex');
    const derivedBuf = await scryptAsync(password, salt, keyBuf.length);
    return keyBuf.length === derivedBuf.length && crypto.timingSafeEqual(keyBuf, derivedBuf);
  } catch {
    return false;
  }
}

/** Cryptographically secure Fisher-Yates shuffle (never mutates input array). */
export function cryptoShuffle<T>(items: readonly T[]): T[] {
  const copy = items.slice();
  for (let i = copy.length - 1; i > 0; i--) {
    const j = crypto.randomInt(0, i + 1);
    const tmp = copy[i];
    copy[i] = copy[j];
    copy[j] = tmp;
  }
  return copy;
}

export function timingSafeCompare(a: string, b: string): boolean {
  const hashA = crypto.createHash('sha256').update(a).digest();
  const hashB = crypto.createHash('sha256').update(b).digest();
  return crypto.timingSafeEqual(hashA, hashB);
}

export function signToken(payload: Omit<TokenPayload, 'iat' | 'exp' | 'jti'>, ttlSeconds = 60 * 60 * 8): string {
  const now = Math.floor(Date.now() / 1000);
  const fullPayload: TokenPayload = {
    ...payload,
    iat: now,
    exp: now + ttlSeconds,
    jti: crypto.randomBytes(12).toString('hex'),
  };
  const encoded = Buffer.from(JSON.stringify(fullPayload)).toString('base64url');
  const sig = crypto.createHmac('sha256', SESSION_SECRET).update(encoded).digest('base64url');
  return `${encoded}.${sig}`;
}

const revokedTokens = new Map<string, number>();

function pruneRevokedTokens(): void {
  const nowSec = Math.floor(Date.now() / 1000);
  for (const [jti, exp] of revokedTokens.entries()) {
    if (exp <= nowSec) revokedTokens.delete(jti);
  }
}

export function revokeToken(jti: string | undefined, exp: number | undefined): void {
  if (!jti || !exp) return;
  revokedTokens.set(jti, exp);
  if (revokedTokens.size > 5000) pruneRevokedTokens();
}

export function isTokenRevoked(jti: string | undefined): boolean {
  if (!jti) return false;
  const exp = revokedTokens.get(jti);
  if (!exp) return false;
  if (exp <= Math.floor(Date.now() / 1000)) {
    revokedTokens.delete(jti);
    return false;
  }
  return true;
}

export function verifyToken(token: string | undefined): TokenPayload | null {
  if (!token || !token.includes('.')) return null;
  const [encoded, sig] = token.split('.');
  if (!encoded || !sig) return null;
  const expectedSig = crypto.createHmac('sha256', SESSION_SECRET).update(encoded).digest('base64url');
  const sigBuf = Buffer.from(sig);
  const expectedBuf = Buffer.from(expectedSig);
  if (sigBuf.length !== expectedBuf.length || !crypto.timingSafeEqual(sigBuf, expectedBuf)) {
    return null;
  }
  try {
    const payload = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8')) as TokenPayload;
    if (!payload.exp || payload.exp < Math.floor(Date.now() / 1000)) return null;
    if (!payload.sub || (payload.role !== 'student' && payload.role !== 'admin')) return null;
    if (isTokenRevoked(payload.jti)) return null;
    return payload;
  } catch {
    return null;
  }
}

/** Simple sliding-window in-memory rate limiter for auth routes */
const attemptsMap = new Map<string, number[]>();

function pruneRateLimits(now: number, maxWindowMs: number): void {
  for (const [k, history] of attemptsMap.entries()) {
    const active = history.filter((ts) => now - ts < maxWindowMs);
    if (active.length === 0) {
      attemptsMap.delete(k);
    } else if (active.length !== history.length) {
      attemptsMap.set(k, active);
    }
  }
}

export function checkRateLimit(key: string, maxAttempts = 8, windowMs = 15 * 60 * 1000): { allowed: boolean; retryAfterSec: number } {
  const now = Date.now();
  if (attemptsMap.size > 2000) {
    pruneRateLimits(now, windowMs);
  }
  const history = (attemptsMap.get(key) || []).filter((ts) => now - ts < windowMs);
  if (history.length >= maxAttempts) {
    const oldest = history[0];
    const retryAfterSec = Math.max(1, Math.ceil((windowMs - (now - oldest)) / 1000));
    attemptsMap.set(key, history);
    return { allowed: false, retryAfterSec };
  }
  history.push(now);
  attemptsMap.set(key, history);
  return { allowed: true, retryAfterSec: 0 };
}

export function clearRateLimit(key: string): void {
  attemptsMap.delete(key);
}

export function sanitizeCsvCell(value: string | number | boolean | null | undefined): string {
  const str = String(value ?? '');
  const neutralized = /^[=+\-@\t\r]/.test(str) ? `'${str}` : str;
  return neutralized;
}

export function normalizeOutputForCompare(value: string): string {
  return value
    .replace(/\r\n/g, '\n')
    .replace(/\r/g, '\n')
    .split('\n')
    .map((line) => line.replace(/[ \t]+$/g, ''))
    .join('\n')
    .trim();
}

export function safeImageDataUrl(value: unknown): string {
  if (typeof value !== 'string') return '';
  const trimmed = value.trim();
  if (!trimmed) return '';
  if (/^data:image\/(png|jpeg|jpg|webp);base64,[A-Za-z0-9+/=]+$/.test(trimmed) && trimmed.length <= 2_200_000) {
    return trimmed;
  }
  return '';
}
