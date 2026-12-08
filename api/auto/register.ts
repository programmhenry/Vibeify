import type { AutoUser } from '../../server/automation.js';
import { HttpError } from '../../server/gemini.js';
import { keys, kv, kvReady, setJson } from '../../server/kv.js';
import { handler, json, requireUser } from '../../server/http.js';
import { body, str } from '../../server/validate.js';

/** Automatik einschalten: eigene Spotify-Freigabe (Refresh-Token) für den Server hinterlegen. */
export const POST = handler(async (request) => {
  const userId = await requireUser(request);
  if (!kvReady()) throw new HttpError(503, 'Speicher für die Automatik ist nicht eingerichtet.');
  const data = await body(request, 4_000);
  const refresh = str(data.refresh, 1000);
  const clientId = str(data.clientId, 64);
  if (!refresh || !/^[a-f0-9]{32}$/i.test(clientId)) throw new HttpError(400, 'Ungültige Freigabe.');

  // Prüfen, dass die Freigabe wirklich zu diesem Konto gehört.
  const res = await fetch('https://accounts.spotify.com/api/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ grant_type: 'refresh_token', refresh_token: refresh, client_id: clientId }),
  });
  const tok = (await res.json().catch(() => ({}))) as { access_token?: string; refresh_token?: string };
  if (!res.ok || !tok.access_token) throw new HttpError(400, 'Spotify hat die Freigabe abgelehnt.');
  const me = (await (await fetch('https://api.spotify.com/v1/me', { headers: { Authorization: `Bearer ${tok.access_token}` } })).json()) as { id?: string };
  if (me.id !== userId) throw new HttpError(403, 'Die Freigabe gehört zu einem anderen Konto.');

  const user: AutoUser = { id: userId, clientId, refresh: tok.refresh_token ?? refresh, since: Date.now() };
  await setJson(keys.user(userId), user);
  await kv('SADD', keys.users, userId);
  return json({ ok: true });
});

/** Automatik ausschalten: Freigabe löschen. */
export const DELETE = handler(async (request) => {
  const userId = await requireUser(request);
  if (kvReady()) {
    await kv('DEL', keys.user(userId));
    await kv('SREM', keys.users, userId);
  }
  return json({ ok: true });
});
