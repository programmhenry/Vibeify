import { discover, type DiscoverMode, type Taste } from '../../server/ai.js';
import { HttpError } from '../../server/gemini.js';
import { handler, json, requireUser } from '../../server/http.js';

export const maxDuration = 60;

export const POST = handler(async (request) => {
  await requireUser(request);
  const { taste, mode, count } = (await request.json()) as { taste: Taste; mode: DiscoverMode; count?: number };
  if (!taste || !['tiktok', 'new', 'similar', 'mixed'].includes(mode)) throw new HttpError(400, 'Ungültige Anfrage.');
  return json(await discover(taste, mode, Math.min(40, count ?? 30)));
});
