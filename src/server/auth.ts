import crypto from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';
import type { NextFunction, Request, Response } from 'express';
import { CITY_COORDS, type DietType, type UserProfile } from '../shared/types.js';
import { normalizeAllergens, normalizeDiet } from './guardrails.js';

const TOKEN_TTL_MS = 1000 * 60 * 60 * 24 * 30; // 30 days

function hashToken(token: string): string {
  return crypto.createHash('sha256').update(token).digest('hex');
}

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

export function verifyPassword(password: string, stored: string): boolean {
  const [salt, keyHex] = stored.split(':');
  if (!salt || !keyHex) return false;
  const derived = crypto.scryptSync(password, salt, 64);
  const storedBuf = Buffer.from(keyHex, 'hex');
  if (derived.length !== storedBuf.length) return false;
  return crypto.timingSafeEqual(derived, storedBuf);
}

interface UserRow {
  id: string;
  email: string;
  name: string;
  password_hash: string;
  city: string;
  address: string;
  lat: number;
  lng: number;
  diet: DietType;
  allergens_json: string;
  budget: number | null;
  created_at: string;
}

export function rowToUserProfile(row: UserRow): UserProfile {
  let allergens: string[] = [];
  try {
    allergens = JSON.parse(row.allergens_json) as string[];
  } catch {
    allergens = [];
  }
  return {
    id: row.id,
    email: row.email,
    name: row.name,
    city: row.city,
    address: row.address,
    lat: row.lat,
    lng: row.lng,
    diet: normalizeDiet(row.diet),
    allergens: normalizeAllergens(allergens),
    budget: row.budget ?? null,
    created_at: row.created_at,
  };
}

export function getUserById(db: DatabaseSync, userId: string): UserProfile | null {
  const row = db.prepare('SELECT * FROM users WHERE id = ?').get(userId) as UserRow | undefined;
  return row ? rowToUserProfile(row) : null;
}

export function issueToken(db: DatabaseSync, userId: string, label = 'session'): string {
  const rawToken = `twg_${crypto.randomBytes(24).toString('base64url')}`;
  const now = new Date();
  const expiresAt = new Date(now.getTime() + TOKEN_TTL_MS);

  db.prepare(`
    INSERT INTO tokens (token_hash, user_id, label, expires_at, revoked, created_at)
    VALUES (?, ?, ?, ?, 0, ?)
  `).run(hashToken(rawToken), userId, label, expiresAt.toISOString(), now.toISOString());

  return rawToken;
}

export function revokeToken(db: DatabaseSync, token: string): void {
  db.prepare('UPDATE tokens SET revoked = 1 WHERE token_hash = ?').run(hashToken(token));
}

export function resolveUserFromToken(db: DatabaseSync, token: string): UserProfile | null {
  if (!token || token.length < 8) return null;
  const row = db.prepare(`
    SELECT u.*
    FROM tokens t
    JOIN users u ON u.id = t.user_id
    WHERE t.token_hash = ?
      AND t.revoked = 0
      AND t.expires_at > ?
  `).get(hashToken(token), new Date().toISOString()) as UserRow | undefined;
  return row ? rowToUserProfile(row) : null;
}

export function normalizeCity(city: string | undefined): string {
  if (!city) return 'Bengaluru';
  const target = city.trim().toLowerCase();
  const match = Object.keys(CITY_COORDS).find((c) => c.toLowerCase() === target);
  if (match) return match;
  if (target === 'bangalore') return 'Bengaluru';
  if (target === 'new delhi' || target === 'ncr') return 'Delhi';
  if (target === 'bombay') return 'Mumbai';
  if (target === 'madras') return 'Chennai';
  return 'Bengaluru';
}

export function createUser(
  db: DatabaseSync,
  input: {
    email: string;
    name: string;
    password: string;
    city?: string;
    address?: string;
    diet?: string;
    allergens?: string[];
    budget?: number | null;
    isEval?: boolean;
  }
): UserProfile {
  const id = `usr_${crypto.randomBytes(8).toString('hex')}`;
  const city = normalizeCity(input.city);
  const coords = CITY_COORDS[city] ?? CITY_COORDS.Bengaluru;
  const diet = normalizeDiet(input.diet);
  const allergens = normalizeAllergens(input.allergens);
  const address = input.address?.trim() || coords.defaultAddress;
  const budget = typeof input.budget === 'number' && Number.isFinite(input.budget) && input.budget > 0
    ? Math.round(input.budget)
    : null;
  const createdAt = new Date().toISOString();

  db.prepare(`
    INSERT INTO users (
      id, email, name, password_hash, city, address, lat, lng,
      diet, allergens_json, budget, is_eval, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    id,
    input.email.trim().toLowerCase(),
    input.name.trim() || 'Twiggy Diner',
    hashPassword(input.password),
    city,
    address,
    coords.lat,
    coords.lng,
    diet,
    JSON.stringify(allergens),
    budget,
    input.isEval ? 1 : 0,
    createdAt
  );

  return getUserById(db, id)!;
}

export function createEvalUserAndToken(
  db: DatabaseSync,
  profile: {
    diet?: string;
    allergens?: string[];
    city?: string;
    budget?: number | null;
    address?: string;
    name?: string;
  }
): { token: string; user: UserProfile } {
  const suffix = crypto.randomBytes(6).toString('hex');
  const user = createUser(db, {
    email: `eval-${suffix}@twiggy.local`,
    name: profile.name?.trim() || `Eval User ${suffix.slice(0, 4)}`,
    password: crypto.randomBytes(16).toString('hex'),
    city: profile.city,
    address: profile.address,
    diet: profile.diet,
    allergens: profile.allergens,
    budget: profile.budget ?? 500,
    isEval: true,
  });
  const token = issueToken(db, user.id, 'eval');
  return { token, user };
}

export function authenticateCredentials(
  db: DatabaseSync,
  email: string,
  password: string
): { token: string; user: UserProfile } | null {
  const row = db
    .prepare('SELECT * FROM users WHERE email = ?')
    .get(email.trim().toLowerCase()) as UserRow | undefined;
  if (!row) return null;
  if (!verifyPassword(password, row.password_hash)) return null;
  const token = issueToken(db, row.id, 'login');
  return { token, user: rowToUserProfile(row) };
}

export function updateUserProfile(
  db: DatabaseSync,
  userId: string,
  patch: {
    name?: string;
    city?: string;
    address?: string;
    diet?: string;
    allergens?: string[];
    budget?: number | null;
  }
): UserProfile | null {
  const existing = getUserById(db, userId);
  if (!existing) return null;

  const city = patch.city ? normalizeCity(patch.city) : existing.city;
  const coords = city !== existing.city ? (CITY_COORDS[city] ?? CITY_COORDS.Bengaluru) : { lat: existing.lat, lng: existing.lng };
  const address = patch.address?.trim() || (city !== existing.city ? (CITY_COORDS[city]?.defaultAddress ?? existing.address) : existing.address);
  const diet = patch.diet !== undefined ? normalizeDiet(patch.diet) : existing.diet;
  const allergens = patch.allergens !== undefined ? normalizeAllergens(patch.allergens) : existing.allergens;
  const budget = patch.budget === undefined ? existing.budget : patch.budget && patch.budget > 0 ? Math.round(patch.budget) : null;
  const name = patch.name?.trim() || existing.name;

  db.prepare(`
    UPDATE users
    SET name = ?, city = ?, address = ?, lat = ?, lng = ?, diet = ?, allergens_json = ?, budget = ?
    WHERE id = ?
  `).run(name, city, address, coords.lat, coords.lng, diet, JSON.stringify(allergens), budget, userId);

  return getUserById(db, userId);
}

export function seedDemoUsers(db: DatabaseSync): void {
  const demos = [
    {
      email: 'aarav@twiggy.demo',
      name: 'Aarav Sharma',
      password: 'demo-password-123',
      city: 'Bengaluru',
      address: '42 Indiranagar 100ft Rd, Bengaluru',
      diet: 'veg',
      allergens: ['peanut'],
      budget: 450,
    },
    {
      email: 'meera@twiggy.demo',
      name: 'Meera Shah',
      password: 'demo-password-123',
      city: 'Mumbai',
      address: '18 Bandra West, Pali Hill, Mumbai',
      diet: 'jain',
      allergens: ['gluten'],
      budget: 600,
    },
    {
      email: 'karthik@twiggy.demo',
      name: 'Karthik Nair',
      password: 'demo-password-123',
      city: 'Chennai',
      address: '15 Adyar Sardar Patel Rd, Chennai',
      diet: 'nonveg',
      allergens: ['shellfish'],
      budget: 800,
    },
  ];

  for (const d of demos) {
    const exists = db.prepare('SELECT id FROM users WHERE email = ?').get(d.email);
    if (!exists) {
      createUser(db, d);
    }
  }
}

export function extractBearerToken(req: Request): string | null {
  const header = req.headers.authorization;
  if (typeof header === 'string' && header.toLowerCase().startsWith('bearer ')) {
    const tok = header.slice(7).trim();
    if (tok) return tok;
  }
  const qToken = req.query.token;
  if (typeof qToken === 'string' && qToken.trim()) {
    return qToken.trim();
  }
  return null;
}

export interface AuthedRequest extends Request {
  user?: UserProfile;
  authToken?: string;
}

export function requireAuth(db: DatabaseSync) {
  return (req: AuthedRequest, res: Response, next: NextFunction): void => {
    const token = extractBearerToken(req);
    if (!token) {
      res.status(401).json({ error: 'Authentication required. Provide Authorization: Bearer <token>.' });
      return;
    }
    const user = resolveUserFromToken(db, token);
    if (!user) {
      res.status(401).json({ error: 'Invalid or expired bearer token.' });
      return;
    }
    req.user = user;
    req.authToken = token;
    next();
  };
}
