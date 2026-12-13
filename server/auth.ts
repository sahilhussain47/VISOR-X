import crypto from 'node:crypto';
import type { Request, Response, NextFunction } from 'express';
import { serverConfig } from './config';
import { store } from './store';

export interface StaffSessionClaims {
  staffName: string;
  role: 'admin' | 'supervisor' | 'staff';
  exp: number;
}

function hashPasscode(passcode: string, salt?: string): string {
  const s = salt || crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(passcode, s, 64).toString('hex');
  return `${s}:${derived}`;
}

function verifyPasscodeHash(passcode: string, storedHash: string): boolean {
  const [salt, keyHex] = storedHash.split(':');
  if (!salt || !keyHex) return false;
  const derived = crypto.scryptSync(passcode, salt, 64);
  const storedBuf = Buffer.from(keyHex, 'hex');
  if (derived.length !== storedBuf.length) return false;
  return crypto.timingSafeEqual(derived, storedBuf);
}

export function signStaffToken(claims: StaffSessionClaims): string {
  const payload = Buffer.from(JSON.stringify(claims)).toString('base64url');
  const sig = crypto
    .createHmac('sha256', serverConfig.sessionSecret)
    .update(payload)
    .digest('base64url');
  return `${payload}.${sig}`;
}

export function verifyStaffToken(token: string): StaffSessionClaims | null {
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [payload, sig] = parts;
  const expected = crypto
    .createHmac('sha256', serverConfig.sessionSecret)
    .update(payload)
    .digest('base64url');
  const sigBuf = Buffer.from(sig);
  const expBuf = Buffer.from(expected);
  if (sigBuf.length !== expBuf.length) return null;
  if (!crypto.timingSafeEqual(sigBuf, expBuf)) return null;

  try {
    const claims = JSON.parse(
      Buffer.from(payload, 'base64url').toString('utf-8')
    ) as StaffSessionClaims;
    if (Date.now() > claims.exp) return null;
    return claims;
  } catch {
    return null;
  }
}

export function getAuthBootstrapStatus() {
  const envPasscodeSet = Boolean(serverConfig.staffPasscode);
  const claimedHashSet = Boolean(store.getSnapshot().staff_auth_hash);
  return {
    requiresFirstRunClaim: !envPasscodeSet && !claimedHashSet,
    envPasscodeConfigured: envPasscodeSet,
  };
}

export async function claimStaffPasscode(
  passcode: string,
  staffName: string
): Promise<{ token: string; staffName: string; role: 'admin' }> {
  if (serverConfig.staffPasscode) {
    throw new Error('Staff passcode is already configured via environment secret.');
  }
  const snap = store.getSnapshot();
  if (snap.staff_auth_hash) {
    throw new Error('Staff admin passcode has already been claimed.');
  }
  if (!passcode || passcode.trim().length < 4) {
    throw new Error('Passcode must be at least 4 characters.');
  }

  const hashed = hashPasscode(passcode.trim());
  await store.withTransaction((db) => {
    db.staff_auth_hash = hashed;
  });

  const claims: StaffSessionClaims = {
    staffName: staffName.trim() || 'Duty Supervisor',
    role: 'admin',
    exp: Date.now() + 1000 * 60 * 60 * 12,
  };
  return {
    token: signStaffToken(claims),
    staffName: claims.staffName,
    role: 'admin',
  };
}

export function loginStaff(
  passcode: string,
  staffName?: string
): { token: string; staffName: string; role: 'admin' } | null {
  if (serverConfig.staffPasscode) {
    if (passcode !== serverConfig.staffPasscode) return null;
  } else {
    const hash = store.getSnapshot().staff_auth_hash;
    if (!hash || !verifyPasscodeHash(passcode, hash)) return null;
  }

  const claims: StaffSessionClaims = {
    staffName: (staffName || 'Duty Supervisor').trim(),
    role: 'admin',
    exp: Date.now() + 1000 * 60 * 60 * 12,
  };
  return {
    token: signStaffToken(claims),
    staffName: claims.staffName,
    role: 'admin',
  };
}

export function getOptionalStaffClaims(req: Request): StaffSessionClaims | null {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return null;
  }
  const token = authHeader.slice('Bearer '.length).trim();
  return verifyStaffToken(token);
}

export function requireStaffAuth(
  req: Request,
  res: Response,
  next: NextFunction
): void {
  const claims = getOptionalStaffClaims(req);
  if (!claims) {
    res.status(401).json({
      error: 'Staff authentication required. Please sign in to the Staff Desk.',
    });
    return;
  }
  (req as Request & { staffUser?: StaffSessionClaims }).staffUser = claims;
  next();
}

export interface PatientSessionClaims {
  scope: 'patient';
  patientId: string;
  patientUid: string;
  exp: number;
}

export function signPatientToken(patientId: string, patientUid: string): string {
  const claims: PatientSessionClaims = {
    scope: 'patient',
    patientId,
    patientUid,
    exp: Date.now() + 1000 * 60 * 60 * 4, // 4-hour verified lookup token
  };
  const payload = Buffer.from(JSON.stringify(claims)).toString('base64url');
  const sig = crypto
    .createHmac('sha256', serverConfig.sessionSecret)
    .update(payload)
    .digest('base64url');
  return `pat.${payload}.${sig}`;
}

export function verifyPatientToken(token: string): PatientSessionClaims | null {
  if (!token.startsWith('pat.')) return null;
  const parts = token.slice(4).split('.');
  if (parts.length !== 2) return null;
  const [payload, sig] = parts;
  const expected = crypto
    .createHmac('sha256', serverConfig.sessionSecret)
    .update(payload)
    .digest('base64url');
  const sigBuf = Buffer.from(sig);
  const expBuf = Buffer.from(expected);
  if (sigBuf.length !== expBuf.length) return null;
  if (!crypto.timingSafeEqual(sigBuf, expBuf)) return null;

  try {
    const claims = JSON.parse(
      Buffer.from(payload, 'base64url').toString('utf-8')
    ) as PatientSessionClaims;
    if (claims.scope !== 'patient' || Date.now() > claims.exp) return null;
    return claims;
  } catch {
    return null;
  }
}

export function getVerifiedPatientFromHeader(req: Request): PatientSessionClaims | null {
  const headerToken =
    typeof req.headers['x-patient-token'] === 'string'
      ? req.headers['x-patient-token'].trim()
      : '';
  if (headerToken) return verifyPatientToken(headerToken);

  const authHeader = req.headers.authorization;
  if (authHeader?.startsWith('Bearer pat.')) {
    return verifyPatientToken(authHeader.slice('Bearer '.length).trim());
  }
  return null;
}

