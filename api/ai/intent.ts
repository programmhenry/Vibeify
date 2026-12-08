import { parseIntent } from '../../server/ai.js';
import { HttpError } from '../../server/gemini.js';
import { handler, json, requireUser } from '../../server/http.js';
import type { Intent } from '../../src/engine/types.js';

export const maxDuration = 30;

export const POST = handler(async (request) => {
  await requireUser(request);
  const { prompt, current } = (await request.json()) as { prompt: string; current?: Intent };
  if (!prompt?.trim() || prompt.length > 500) throw new HttpError(400, 'Beschreibung fehlt oder ist zu lang.');
  return json({ intent: await parseIntent(prompt.trim(), current) });
});
