import { parseIntent } from '../../server/ai.js';
import { HttpError } from '../../server/gemini.js';
import { handler, json, requireUser } from '../../server/http.js';
import { GENRES, MOODS, SCENES, body, int, oneOf, str } from '../../server/validate.js';
import type { Intent } from '../../src/engine/types.js';

export const maxDuration = 30;

export const POST = handler(async (request) => {
  await requireUser(request);
  const data = await body(request, 8_000);
  const prompt = str(data.prompt, 501).trim();
  if (!prompt || prompt.length > 500) throw new HttpError(400, 'Beschreibung fehlt oder ist zu lang.');
  // Nur die bekannten Felder der bisherigen Absicht durchreichen, alle begrenzt.
  const c = data.current as Record<string, unknown> | undefined;
  const current: Intent | undefined = c && typeof c === 'object'
    ? {
        name: str(c.name, 80),
        description: str(c.description, 200),
        energy: Array.isArray(c.energy) ? [int(c.energy[0], 1, 5, 1), int(c.energy[1], 1, 5, 5)] : [1, 5],
        genres: oneOf(c.genres, GENRES),
        scenes: oneOf(c.scenes, SCENES),
        moods: oneOf(c.moods, MOODS),
        loopShare: Math.min(1, Math.max(0, Number(c.loopShare) || 0)),
        discoveryShare: Math.min(1, Math.max(0, Number(c.discoveryShare) || 0)),
        length: int(c.length, 5, 150, 50),
        curve: (['peak', 'rise', 'fall', 'flat'] as const).find((x) => x === c.curve) ?? 'flat',
      }
    : undefined;
  return json({ intent: await parseIntent(prompt, current) });
});
