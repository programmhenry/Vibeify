import type { SyncedState } from '../../server/automation.js';
import { getJson, keys, kv, kvReady, setJson } from '../../server/kv.js';
import { handler, json, requireUser } from '../../server/http.js';
import { body } from '../../server/validate.js';

/** Status der Hintergrund-Automatik plus synchronisierter Stand (ohne DNA, die hat der Browser selbst). */
export const GET = handler(async (request) => {
  const userId = await requireUser(request);
  if (!kvReady()) return json({ available: false, enabled: false });
  const [user, state, last] = await Promise.all([
    getJson(keys.user(userId)),
    getJson<SyncedState>(keys.state(userId)),
    kv<string | null>('LINDEX', keys.log(userId), 0),
  ]);
  const { dna: _dna, ...rest } = state ?? {};
  return json({ available: true, enabled: Boolean(user), lastRun: last ? JSON.parse(last) : null, state: rest });
});

/** Browser schickt DNA, Feedback und Verlauf, damit die Automatik mit denselben Daten arbeitet. */
export const POST = handler(async (request) => {
  const userId = await requireUser(request);
  if (!kvReady() || !(await getJson(keys.user(userId)))) return json({ ok: false });
  const incoming = (await body(request, 2_500_000)) as SyncedState;
  const current = (await getJson<SyncedState>(keys.state(userId))) ?? {};
  const history = { ...(current.history ?? {}) };
  for (const [id, times] of Object.entries(incoming.history ?? {}))
    if (Array.isArray(times)) history[id] = [...new Set([...(history[id] ?? []), ...times.filter((t) => typeof t === 'number')])].sort().slice(-6);
  const ca = current.auto ?? {};
  const ia = incoming.auto ?? {};
  const browserNewer = (ia.dailyDate ?? '') > (ca.dailyDate ?? '');
  const merged: SyncedState = {
    dna: incoming.dna && typeof incoming.dna === 'object' ? incoming.dna : current.dna,
    feedback: incoming.feedback ?? current.feedback,
    history,
    dailySeen: browserNewer ? incoming.dailySeen : current.dailySeen,
    auto: {
      dailyDate: browserNewer ? ia.dailyDate : ca.dailyDate,
      dailyPlaylistId: (browserNewer ? ia.dailyPlaylistId : ca.dailyPlaylistId) ?? ia.dailyPlaylistId ?? ca.dailyPlaylistId,
      monthly: { ...(ia.monthly ?? {}), ...(ca.monthly ?? {}) },
    },
    updatedAt: Date.now(),
  };
  await setJson(keys.state(userId), merged);
  return json({ ok: true });
});
