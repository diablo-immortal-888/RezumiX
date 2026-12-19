import type { NextFunction, Request, Response } from 'express';
import type { DecodedIdToken } from 'firebase-admin/auth';
import { adminAuth } from '../lib/firebase-admin.ts';

export interface AuthRequest extends Request {
  user?: DecodedIdToken;
}

export const requireAuth = async (
  req: AuthRequest,
  res: Response,
  next: NextFunction
): Promise<void> => {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    res.status(401).json({ error: 'Unauthorized: Missing sign-in token.' });
    return;
  }

  const token = authHeader.slice('Bearer '.length).trim();
  if (!token || token.length < 20) {
    res.status(401).json({ error: 'Unauthorized: Invalid sign-in token.' });
    return;
  }

  try {
    const decoded = await adminAuth.verifyIdToken(token);
    if (!decoded || typeof decoded.uid !== 'string' || !decoded.uid) {
      res.status(401).json({ error: 'Unauthorized: Account identity missing from token.' });
      return;
    }
    req.user = decoded;
    next();
  } catch (error) {
    const code =
      error && typeof error === 'object' && 'code' in error
        ? String((error as { code?: unknown }).code || '')
        : '';
    if (code === 'auth/id-token-expired') {
      res.status(401).json({ error: 'Session expired. Please sign in again.' });
      return;
    }
    if (code === 'auth/id-token-revoked') {
      res.status(401).json({ error: 'Session was revoked. Please sign in again.' });
      return;
    }
    console.error('Error verifying Firebase ID token:', code || 'verification_failed');
    res.status(401).json({ error: 'Unauthorized: Invalid sign-in token.' });
  }
};

export async function verifyOptionalIdToken(
  token: string | undefined | null
): Promise<DecodedIdToken | undefined> {
  const clean = typeof token === 'string' ? token.trim() : '';
  if (!clean || clean.length < 20) {
    return undefined;
  }
  try {
    const decoded = await adminAuth.verifyIdToken(clean);
    if (decoded && typeof decoded.uid === 'string' && decoded.uid) {
      return decoded;
    }
    return undefined;
  } catch {
    return undefined;
  }
}

export const optionalAuth = async (
  req: AuthRequest,
  _res: Response,
  next: NextFunction
): Promise<void> => {
  const authHeader = req.headers.authorization;
  if (authHeader && authHeader.startsWith('Bearer ')) {
    const token = authHeader.slice('Bearer '.length).trim();
    const decoded = await verifyOptionalIdToken(token);
    if (decoded) {
      req.user = decoded;
    }
  }
  next();
};

