import { logRun, runForUser } from '../../server/automation.js';
import { keys, kv, kvReady } from '../../server/kv.js';
import { handler, json } from '../../server/http.js';
import { HttpError } from '../../server/gemini.js';

export const maxDuration = 300;

/** Vercel Cron (einmal täglich). Nur mit CRON_SECRET aufrufbar. */
export const GET = handler(async (request) => {
  const secret = process.env.CRON_SECRET;
  if (!secret || request.headers.get('authorization') !== `Bearer ${secret}`) throw new HttpError(401, 'Nicht erlaubt.');
  if (!kvReady()) return json({ ok: false, reason: 'kein Speicher' });
  const users = await kv<string[]>('SMEMBERS', keys.users);
  const results: Record<string, string> = {};
  for (const id of users) {
    try {
      results[id] = await runForUser(id);
      await logRun(id, results[id], true);
    } catch (e) {
      results[id] = `Fehler: ${(e as Error).message}`;
      await logRun(id, results[id], false).catch(() => {});
    }
  }
  return json({ ok: true, results });
});
