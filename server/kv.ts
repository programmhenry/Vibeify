// Upstash Redis über die REST-API (keine zusätzliche Abhängigkeit).
// Vercel-Marketplace setzt KV_REST_API_URL/TOKEN, ein direktes Upstash-Projekt UPSTASH_REDIS_REST_URL/TOKEN.
import { HttpError } from './gemini.js';

const url = () => process.env.KV_REST_API_URL || process.env.UPSTASH_REDIS_REST_URL;
const token = () => process.env.KV_REST_API_TOKEN || process.env.UPSTASH_REDIS_REST_TOKEN;

export const kvReady = () => Boolean(url() && token());

export async function kv<T = unknown>(...command: (string | number)[]): Promise<T> {
  if (!kvReady()) throw new HttpError(503, 'Speicher für die Automatik ist nicht eingerichtet.');
  const res = await fetch(url()!, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token()}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(command),
  });
  const data = (await res.json().catch(() => ({}))) as { result?: T; error?: string };
  if (!res.ok || data.error) throw new HttpError(502, `Speicherfehler: ${data.error ?? res.status}`);
  return data.result as T;
}

export async function getJson<T>(key: string): Promise<T | null> {
  const raw = await kv<string | null>('GET', key);
  return raw ? (JSON.parse(raw) as T) : null;
}

export async function setJson(key: string, value: unknown) {
  await kv('SET', key, JSON.stringify(value));
}

export const keys = {
  users: 'vibeify:users',
  user: (id: string) => `vibeify:user:${id}`, // Refresh-Token der Automatik
  state: (id: string) => `vibeify:state:${id}`, // DNA, Feedback, Verlauf, Automatik-Stand
  log: (id: string) => `vibeify:log:${id}`,
};
