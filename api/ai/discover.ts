import { discover, type DiscoverMode, type Taste } from '../../server/ai.js';
import { HttpError } from '../../server/gemini.js';
import { handler, json, requireUser } from '../../server/http.js';
import { GENRES, body, int, oneOf, str, strList } from '../../server/validate.js';

export const maxDuration = 60;
const MODES: DiscoverMode[] = ['tiktok', 'new', 'similar', 'mixed'];

export const POST = handler(async (request) => {
  await requireUser(request);
  const data = await body(request, 16_000);
  const mode = data.mode as DiscoverMode;
  const raw = (data.taste ?? {}) as Record<string, unknown>;
  if (!MODES.includes(mode)) throw new HttpError(400, 'Ungültige Anfrage.');
  const taste: Taste = {
    topArtists: strList(raw.topArtists, 25, 100),
    genres: oneOf(raw.genres, GENRES),
    favorites: strList(raw.favorites, 40, 160),
    vibe: str(raw.vibe, 500) || undefined,
  };
  return json(await discover(taste, mode, int(data.count, 1, 40, 30)));
});
