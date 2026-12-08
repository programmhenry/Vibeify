// Spotify-Login per PKCE (kein Client-Secret nötig). Tokens liegen im localStorage.

const DEFAULT_CLIENT_ID = '6af5049db3e24dd9a794fabd6721e7df';
const TOKENS_KEY = 'vibeify.tokens';
const CLIENT_KEY = 'spotify_client_id'; // gleicher Schlüssel wie die alte App
const VERIFIER_KEY = 'vibeify.verifier';

export const SCOPES = [
  'user-library-read',
  'user-library-modify',
  'user-top-read',
  'user-read-recently-played',
  'user-read-playback-state',
  'user-modify-playback-state',
  'playlist-read-private',
  'playlist-read-collaborative',
  'playlist-modify-public',
  'playlist-modify-private',
  'ugc-image-upload',
].join(' ');

export interface Tokens {
  access: string;
  refresh: string;
  expiresAt: number;
  scope?: string;
}

export const clientId = () => localStorage.getItem(CLIENT_KEY) || import.meta.env.VITE_SPOTIFY_CLIENT_ID || DEFAULT_CLIENT_ID;
export const setClientId = (id: string) => localStorage.setItem(CLIENT_KEY, id.trim());
export const redirectUri = () => `${window.location.origin}/`;

function randomString(len: number) {
  const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-._~';
  const bytes = crypto.getRandomValues(new Uint8Array(len));
  return Array.from(bytes, (b) => chars[b % chars.length]).join('');
}

async function challenge(verifier: string) {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier));
  return btoa(String.fromCharCode(...new Uint8Array(digest))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

const PURPOSE_KEY = 'vibeify.purpose';
let serverGrant: Tokens | null = null;
/** Token-Paar, das gerade für die Hintergrund-Automatik geholt wurde (einmalig abholbar). */
export function takeServerGrant() {
  const g = serverGrant;
  serverGrant = null;
  return g;
}

/** purpose 'server': eigene Freigabe für die Automatik, damit Server und Browser getrennte Token-Ketten haben. */
export async function startLogin(purpose: 'app' | 'server' = 'app') {
  const verifier = randomString(96);
  sessionStorage.setItem(VERIFIER_KEY, verifier);
  sessionStorage.setItem(PURPOSE_KEY, purpose);
  const params = new URLSearchParams({
    client_id: clientId(),
    response_type: 'code',
    redirect_uri: redirectUri(),
    scope: SCOPES,
    code_challenge_method: 'S256',
    code_challenge: await challenge(verifier),
  });
  window.location.href = `https://accounts.spotify.com/authorize?${params}`;
}

async function tokenRequest(body: Record<string, string>): Promise<Tokens> {
  const res = await fetch('https://accounts.spotify.com/api/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ client_id: clientId(), ...body }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error_description || data.error || 'Spotify-Anmeldung fehlgeschlagen');
  const prev = loadTokens();
  return {
    access: data.access_token,
    refresh: data.refresh_token || body.refresh_token || prev?.refresh || '',
    expiresAt: Date.now() + data.expires_in * 1000,
    scope: data.scope,
  };
}

/** Nach der Rückkehr von Spotify: ?code=… gegen Tokens tauschen. */
export async function completeLoginFromUrl(): Promise<Tokens | null> {
  const url = new URL(window.location.href);
  const code = url.searchParams.get('code');
  const error = url.searchParams.get('error');
  if (!code && !error) return null;
  window.history.replaceState({}, '', '/');
  if (error) throw new Error(error === 'access_denied' ? 'Anmeldung abgebrochen.' : error);
  const verifier = sessionStorage.getItem(VERIFIER_KEY);
  if (!verifier) throw new Error('Anmeldung abgelaufen, bitte nochmal.');
  const tokens = await tokenRequest({ grant_type: 'authorization_code', code: code!, redirect_uri: redirectUri(), code_verifier: verifier });
  sessionStorage.removeItem(VERIFIER_KEY);
  const purpose = sessionStorage.getItem(PURPOSE_KEY);
  sessionStorage.removeItem(PURPOSE_KEY);
  if (purpose === 'server' && loadTokens()) {
    serverGrant = tokens; // nicht im Browser speichern, geht direkt an den Server
    return null;
  }
  saveTokens(tokens);
  return tokens;
}

export function loadTokens(): Tokens | null {
  try {
    const t = JSON.parse(localStorage.getItem(TOKENS_KEY) || 'null');
    return t?.access ? t : null;
  } catch {
    return null;
  }
}

export function saveTokens(t: Tokens) {
  localStorage.setItem(TOKENS_KEY, JSON.stringify(t));
}

export function logout() {
  localStorage.removeItem(TOKENS_KEY);
}

let refreshing: Promise<Tokens> | null = null;

/** Gültiges Access-Token; erneuert automatisch kurz vor Ablauf. */
export async function accessToken(): Promise<string> {
  const t = loadTokens();
  if (!t) throw new Error('Nicht angemeldet');
  if (Date.now() < t.expiresAt - 60_000) return t.access;
  refreshing ??= tokenRequest({ grant_type: 'refresh_token', refresh_token: t.refresh })
    .then((n) => {
      saveTokens(n);
      return n;
    })
    .finally(() => {
      refreshing = null;
    });
  return (await refreshing).access;
}

/** Sind alle neuen Berechtigungen erteilt? Sonst einmal neu anmelden. */
export function hasAllScopes(t: Tokens | null) {
  if (!t?.scope) return false;
  const granted = new Set(t.scope.split(' '));
  return SCOPES.split(' ').every((s) => granted.has(s));
}
