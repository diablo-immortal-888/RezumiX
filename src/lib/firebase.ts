import { getApp, getApps, initializeApp } from 'firebase/app';
import { getAuth, GoogleAuthProvider } from 'firebase/auth';
import firebaseConfig from '../../firebase-applet-config.json';
import { QuotaStatus } from '../types/career';

const app = getApps().length ? getApp() : initializeApp(firebaseConfig);
export const auth = getAuth(app);
export const googleProvider = new GoogleAuthProvider();
googleProvider.setCustomParameters({ prompt: 'select_account' });

type QuotaListener = (quota: QuotaStatus) => void;
const quotaListeners = new Set<QuotaListener>();

export function subscribeQuotaUpdates(listener: QuotaListener): () => void {
  quotaListeners.add(listener);
  return () => {
    quotaListeners.delete(listener);
  };
}

export function publishQuotaUpdate(quota: QuotaStatus | null | undefined): void {
  if (!quota || typeof quota.limit !== 'number' || typeof quota.remaining !== 'number') {
    return;
  }
  for (const listener of quotaListeners) {
    listener(quota);
  }
}

export function extractQuotaFromHeaders(headers: Headers): QuotaStatus | null {
  const limitRaw = headers.get('X-Quota-Limit');
  const usedRaw = headers.get('X-Quota-Used');
  const remainingRaw = headers.get('X-Quota-Remaining');
  const resetAt = headers.get('X-Quota-Reset');
  const scopeRaw = headers.get('X-Quota-Scope');

  if (!limitRaw || !usedRaw || !remainingRaw || !resetAt) {
    return null;
  }

  const limit = Number(limitRaw);
  const used = Number(usedRaw);
  const remaining = Number(remainingRaw);
  if (!Number.isFinite(limit) || !Number.isFinite(used) || !Number.isFinite(remaining)) {
    return null;
  }

  return {
    limit,
    used,
    remaining,
    resetAt,
    scope: scopeRaw === 'account' ? 'account' : 'guest',
  };
}

async function syncQuotaFromResponse(response: Response): Promise<void> {
  const headerQuota = extractQuotaFromHeaders(response.headers);
  if (headerQuota) {
    publishQuotaUpdate(headerQuota);
  }
  if (response.status === 429) {
    try {
      const cloned = response.clone();
      const body = (await cloned.json()) as { quota?: QuotaStatus };
      if (body?.quota) {
        publishQuotaUpdate(body.quota);
      }
    } catch {
      // ignore non-JSON 429 bodies
    }
  }
}

export async function getOptionalIdToken(forceRefresh = false): Promise<string | null> {
  try {
    await auth.authStateReady();
    const user = auth.currentUser;
    if (!user) return null;
    return await user.getIdToken(forceRefresh);
  } catch {
    return null;
  }
}

export async function authFetch(input: string, init: RequestInit = {}): Promise<Response> {
  await auth.authStateReady();
  const user = auth.currentUser;
  if (!user) {
    throw new Error('User must be signed in.');
  }

  const buildRequest = async (forceRefresh: boolean): Promise<Response> => {
    const token = await user.getIdToken(forceRefresh);
    const headers = new Headers(init.headers);
    headers.set('Authorization', `Bearer ${token}`);
    if (typeof init.body === 'string' && !headers.has('Content-Type')) {
      headers.set('Content-Type', 'application/json');
    }
    return fetch(input, { ...init, headers });
  };

  let response = await buildRequest(false);
  if (response.status === 401) {
    response = await buildRequest(true);
  }
  await syncQuotaFromResponse(response);
  return response;
}

export async function optionalAuthFetch(input: string, init: RequestInit = {}): Promise<Response> {
  await auth.authStateReady();
  const user = auth.currentUser;

  const buildRequest = async (forceRefresh: boolean): Promise<Response> => {
    const headers = new Headers(init.headers);
    if (user) {
      try {
        const token = await user.getIdToken(forceRefresh);
        headers.set('Authorization', `Bearer ${token}`);
      } catch {
        // Proceed unauthenticated if token refresh fails
      }
    }
    if (typeof init.body === 'string' && !headers.has('Content-Type')) {
      headers.set('Content-Type', 'application/json');
    }
    return fetch(input, { ...init, headers });
  };

  let response = await buildRequest(false);
  if (response.status === 401 && user) {
    response = await buildRequest(true);
  }
  await syncQuotaFromResponse(response);
  return response;
}
