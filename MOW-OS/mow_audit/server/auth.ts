import crypto from 'crypto';
import type { Request, Response, NextFunction } from 'express';
import { getDb } from './db.ts';

const DEVELOPMENT_SESSION_SECRET = crypto.randomBytes(32).toString('hex');

function getSigningSecret(): string {
  const secret = process.env.SESSION_SECRET;
  if (secret && secret.length >= 32) return secret;
  if (process.env.NODE_ENV !== 'production') return DEVELOPMENT_SESSION_SECRET;
  throw new Error('SESSION_SECRET must be configured with at least 32 characters.');
}

export function hashPassword(password: string, salt?: string): { hash: string; salt: string } {
  const actualSalt = salt || crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, actualSalt, 64).toString('hex');
  return { hash: derived, salt: actualSalt };
}

export function verifyPassword(password: string, storedHash: string, storedSalt: string): boolean {
  const derived = crypto.scryptSync(password, storedSalt, 64);
  const storedBuf = Buffer.from(storedHash, 'hex');
  if (derived.length !== storedBuf.length) return false;
  return crypto.timingSafeEqual(derived, storedBuf);
}

export interface SessionTokenPayload {
  staffId: string;
  roleName: 'owner' | 'manager' | 'cashier';
  branchId: string;
  exp: number;
}

export function signSessionToken(payload: Omit<SessionTokenPayload, 'exp'>, ttlMinutes = 480): string {
  const fullPayload: SessionTokenPayload = {
    ...payload,
    exp: Date.now() + ttlMinutes * 60 * 1000,
  };
  const encoded = Buffer.from(JSON.stringify(fullPayload)).toString('base64url');
  const sig = crypto.createHmac('sha256', getSigningSecret()).update(encoded).digest('base64url');
  return `${encoded}.${sig}`;
}

export function verifySessionToken(token: string): SessionTokenPayload | null {
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [encoded, sig] = parts;
  const expectedSig = crypto.createHmac('sha256', getSigningSecret()).update(encoded).digest('base64url');
  const sigBuf = Buffer.from(sig);
  const expBuf = Buffer.from(expectedSig);
  if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
    return null;
  }
  try {
    const parsed = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8')) as SessionTokenPayload;
    if (!parsed.exp || parsed.exp < Date.now()) return null;
    return parsed;
  } catch {
    return null;
  }
}

export interface AuthedStaff {
  id: string;
  name: string;
  email: string;
  branchId: string;
  roleName: 'owner' | 'manager' | 'cashier';
  permissions: string[];
}

export interface AuthedRequest extends Request {
  staff?: AuthedStaff;
}

export function requireAuth(req: AuthedRequest, res: Response, next: NextFunction): void {
  const header = req.headers.authorization;
  if (!header || !header.startsWith('Bearer ')) {
    res.status(401).json({ error: 'Authentication required' });
    return;
  }
  const token = header.slice('Bearer '.length).trim();
  const payload = verifySessionToken(token);
  if (!payload) {
    res.status(401).json({ error: 'Invalid or expired session' });
    return;
  }

  const db = getDb();
  const row = db.prepare(`
    SELECT s.id, s.name, s.email, s.branch_id, s.is_active, r.name AS role_name, r.permissions_json
    FROM staff s
    JOIN roles r ON r.id = s.role_id
    WHERE s.id = ?
  `).get(payload.staffId) as {
    id: string;
    name: string;
    email: string;
    branch_id: string;
    is_active: number;
    role_name: 'owner' | 'manager' | 'cashier';
    permissions_json: string;
  } | undefined;

  if (!row || !row.is_active) {
    res.status(403).json({ error: 'Staff account is disabled or missing' });
    return;
  }

  req.staff = {
    id: row.id,
    name: row.name,
    email: row.email,
    branchId: row.branch_id,
    roleName: row.role_name,
    permissions: JSON.parse(row.permissions_json || '[]'),
  };
  next();
}

export function requirePermission(permission: string) {
  return (req: AuthedRequest, res: Response, next: NextFunction): void => {
    if (!req.staff) {
      res.status(401).json({ error: 'Authentication required' });
      return;
    }
    if (req.staff.roleName === 'owner') {
      next();
      return;
    }
    if (!req.staff.permissions.includes(permission)) {
      res.status(403).json({ error: `Access denied: missing permission '${permission}'` });
      return;
    }
    next();
  };
}

export function requireRole(allowedRoles: Array<'owner' | 'manager' | 'cashier'>) {
  return (req: AuthedRequest, res: Response, next: NextFunction): void => {
    if (!req.staff) {
      res.status(401).json({ error: 'Authentication required' });
      return;
    }
    if (!allowedRoles.includes(req.staff.roleName)) {
      res.status(403).json({ error: 'Access denied for your role' });
      return;
    }
    next();
  };
}

export function recordAuditLog(
  branchId: string,
  staff: AuthedStaff | undefined,
  action: string,
  entityType: string,
  entityId: string,
  previousValue?: unknown,
  newValue?: unknown
): void {
  const db = getDb();
  db.prepare(`
    INSERT INTO audit_logs (id, branch_id, staff_id, staff_name, action, entity_type, entity_id, previous_value, new_value)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    `aud_${crypto.randomUUID()}`,
    branchId,
    staff?.id ?? null,
    staff?.name ?? 'System / Customer',
    action,
    entityType,
    entityId,
    previousValue !== undefined ? JSON.stringify(previousValue) : '',
    newValue !== undefined ? JSON.stringify(newValue) : ''
  );
}
