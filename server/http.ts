import { HttpError, LimitError } from './gemini.js';

const verified = new Map<string, { id: string; until: number }>();

const allowlist = () => (process.env.ALLOWED_SPOTIFY_IDS ?? '').split(',').map((s) => s.trim()).filter(Boolean);

/** Gleiche Freigabe-Regel für API-Aufrufe und den nächtlichen Lauf. */
export function isAllowed(userId: string, localDev = false): boolean {
  const allow = allowlist();
  if (!allow.length) return localDev;
  return allow.includes(userId);
}

/**
 * Nur angemeldete Spotify-Nutzer dürfen die KI nutzen (sonst könnte jeder den Gemini-Schlüssel verbrauchen).
 * Prüft das Spotify-Token einmal bei Spotify und merkt sich das Ergebnis 30 Minuten.
 */
export async function requireUser(request: Request): Promise<string> {
  const token = request.headers.get('authorization')?.replace(/^Bearer\s+/i, '');
  if (!token) throw new HttpError(401, 'Nicht angemeldet.');
  const hit = verified.get(token);
  if (hit && hit.until > Date.now()) return hit.id;
  const res = await fetch('https://api.spotify.com/v1/me', { headers: { Authorization: `Bearer ${token}` } });
  if (!res.ok) throw new HttpError(401, 'Spotify-Anmeldung abgelaufen.');
  const me = (await res.json()) as { id: string };
  // Fail closed: ohne Allowlist könnte jedes Spotify-Konto den Gemini-Key verbrauchen.
  // Einzige Ausnahme ist der lokale Dev-Server auf der Loopback-Adresse.
  const host = new URL(request.url, 'http://x').hostname;
  const localDev = !process.env.VERCEL && (host === '127.0.0.1' || host === 'localhost' || host === '[::1]');
  if (!allowlist().length && !localDev) throw new HttpError(503, 'Server nicht konfiguriert: ALLOWED_SPOTIFY_IDS fehlt.');
  if (!isAllowed(me.id, localDev)) throw new HttpError(403, 'Dieses Spotify-Konto ist nicht freigeschaltet.');
  verified.set(token, { id: me.id, until: Date.now() + 30 * 60_000 });
  return me.id;
}

export function json(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), { status, headers: { 'content-type': 'application/json' } });
}

/** Einheitliche Fehlerbehandlung für alle API-Routen. */
export function handler(fn: (request: Request) => Promise<Response>) {
  return async (request: Request): Promise<Response> => {
    try {
      return await fn(request);
    } catch (e) {
      const status = e instanceof HttpError ? e.status : 500;
      const message = e instanceof Error ? e.message : 'Unbekannter Fehler';
      if (status >= 500) console.error('[api]', e);
      const detail = e instanceof LimitError ? { tried: e.tried, skipped: e.skipped } : undefined;
      return json({ error: message, ...(detail ? { detail } : {}) }, status);
    }
  };
}
