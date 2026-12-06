/**
 * Verifies Firebase Authentication ID tokens with Node's built-in `crypto`
 * against Google's public SecureToken X.509 certificates — no Admin SDK or
 * service account secrets needed.
 */
import { createVerify } from 'node:crypto';

const CERTS_URL =
  'https://www.googleapis.com/robot/v1/metadata/x509/securetoken%40system.gserviceaccount.com';
const DEFAULT_CACHE_MS = 3_600_000;
const CLOCK_SKEW_SEC = 300;

export interface VerifiedUser {
  readonly uid: string;
  readonly name: string | null;
  readonly guest: boolean;
}

export type TokenVerifier = (idToken: string) => Promise<VerifiedUser | null> | VerifiedUser | null;

interface CertCache {
  certs: Readonly<Record<string, string>>;
  expiresAt: number;
}

function parseJsonSegment(segment: string): Record<string, unknown> | null {
  try {
    const parsed: unknown = JSON.parse(Buffer.from(segment, 'base64url').toString('utf8'));
    return typeof parsed === 'object' && parsed !== null && !Array.isArray(parsed)
      ? (parsed as Record<string, unknown>)
      : null;
  } catch {
    return null;
  }
}

function maxAgeMs(cacheControl: string | null): number {
  if (cacheControl === null) return DEFAULT_CACHE_MS;
  const match = /max-age=(\d+)/i.exec(cacheControl);
  const seconds = match?.[1] === undefined ? Number.NaN : Number(match[1]);
  return Number.isFinite(seconds) && seconds > 0 ? seconds * 1000 : DEFAULT_CACHE_MS;
}

/**
 * Builds a Firebase ID token verifier for `projectId`. Accepts an optional
 * certificate loader so unit tests can run with generated RSA keys offline.
 */
export function createFirebaseVerifier(
  projectId: string,
  loadCerts?: () => Promise<CertCache>,
): TokenVerifier {
  let cache: CertCache | null = null;
  let pending: Promise<CertCache> | null = null;

  const fetchGoogleCerts = async (): Promise<CertCache> => {
    const response = await fetch(CERTS_URL, { signal: AbortSignal.timeout(10_000) });
    if (!response.ok) throw new Error(`Certificate fetch returned ${response.status}`);
    const body: unknown = await response.json();
    if (typeof body !== 'object' || body === null || Array.isArray(body)) {
      throw new Error('Malformed certificate map');
    }
    const certs: Record<string, string> = {};
    for (const [kid, pem] of Object.entries(body as Record<string, unknown>)) {
      if (typeof pem === 'string') certs[kid] = pem;
    }
    return {
      certs,
      expiresAt: Date.now() + maxAgeMs(response.headers.get('cache-control')),
    };
  };

  const getCerts = async (forceRefresh: boolean): Promise<Readonly<Record<string, string>>> => {
    if (!forceRefresh && cache !== null && Date.now() < cache.expiresAt) return cache.certs;
    pending ??= (loadCerts ?? fetchGoogleCerts)()
      .then((loaded) => {
        cache = loaded;
        pending = null;
        return loaded;
      })
      .catch((error: unknown) => {
        pending = null;
        throw error;
      });
    return (await pending).certs;
  };

  return async (idToken: string): Promise<VerifiedUser | null> => {
    const parts = idToken.split('.');
    if (parts.length !== 3) return null;
    const [rawHeader, rawPayload, rawSig] = parts;
    if (!rawHeader || !rawPayload || !rawSig) return null;

    const header = parseJsonSegment(rawHeader);
    const payload = parseJsonSegment(rawPayload);
    if (header === null || payload === null) return null;
    if (header.alg !== 'RS256' || typeof header.kid !== 'string' || header.kid === '') return null;

    const nowSec = Math.floor(Date.now() / 1000);
    const { aud, iss, sub, exp, iat, name, firebase } = payload;
    if (aud !== projectId || iss !== `https://securetoken.google.com/${projectId}`) return null;
    if (typeof sub !== 'string' || sub.length === 0 || sub.length > 128) return null;
    if (typeof exp !== 'number' || exp <= nowSec - CLOCK_SKEW_SEC) return null;
    if (typeof iat !== 'number' || iat > nowSec + CLOCK_SKEW_SEC) return null;

    let certs: Readonly<Record<string, string>>;
    try {
      certs = await getCerts(false);
      if (certs[header.kid] === undefined) certs = await getCerts(true);
    } catch {
      return null;
    }
    const cert = certs[header.kid];
    if (cert === undefined) return null;

    try {
      const verifier = createVerify('RSA-SHA256');
      verifier.update(`${rawHeader}.${rawPayload}`);
      verifier.end();
      const signature = Buffer.from(rawSig, 'base64url');
      if (!verifier.verify(cert, signature)) return null;
    } catch {
      return null;
    }

    const provider =
      typeof firebase === 'object' && firebase !== null
        ? (firebase as Record<string, unknown>).sign_in_provider
        : undefined;
    const guest = provider === 'anonymous';
    return {
      uid: sub,
      name: typeof name === 'string' && name.trim() !== '' ? name.trim() : null,
      guest,
    };
  };
}
