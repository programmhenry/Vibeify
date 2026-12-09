import { HttpError } from '../server/gemini.js';
import { handler, json, requireUser } from '../server/http.js';

export const maxDuration = 20;

const SEARCH_URL = 'https://api.openverse.org/v1/images/';
const IMAGE_BYTES = 8 * 1024 * 1024;
const SEARCH_BYTES = 1024 * 1024;
const MAX_REDIRECTS = 3;
const ALLOWED_HOSTS = new Set([
  'api.openverse.org',
  'live.staticflickr.com',
  'upload.wikimedia.org',
  'images.rawpixel.com',
]);
const IMAGE_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp']);
const REDIRECT_STATUSES = new Set([301, 302, 303, 307, 308]);

function httpsUrl(value: unknown): URL | null {
  if (typeof value !== 'string' || value.length > 3000) return null;
  try {
    const url = new URL(value);
    return url.protocol === 'https:' && !url.username && !url.password && !url.port ? url : null;
  } catch {
    return null;
  }
}

function allowedUrl(value: unknown): URL | null {
  const url = httpsUrl(value);
  if (!url) return null;
  return ALLOWED_HOSTS.has(url.hostname) || /^farm[0-9]+\.staticflickr\.com$/.test(url.hostname) ? url : null;
}

async function fetchUpstream(url: URL, signal: AbortSignal, accept: string): Promise<Response> {
  for (let hops = 0; ; hops++) {
    // Revalidate the initial URL and every redirect before opening a connection.
    if (!allowedUrl(url.href)) throw new HttpError(400, 'Diese Bildquelle ist hier nicht verfügbar.');

    const response = await fetch(url, {
      redirect: 'manual',
      headers: { Accept: accept, 'User-Agent': 'Vibeify/1.0 (Cover Studio)' },
      signal,
    });

    if (response.ok) return response;
    await response.body?.cancel();

    if (REDIRECT_STATUSES.has(response.status)) {
      const location = response.headers.get('location');
      if (!location || hops >= MAX_REDIRECTS) throw new HttpError(502, 'Die Bildquelle leitet zu oft oder ungültig weiter.');
      try {
        url = new URL(location, url);
      } catch {
        throw new HttpError(502, 'Die Bildquelle leitet ungültig weiter.');
      }
      continue;
    }

    if (response.status === 429) throw new HttpError(429, 'Die Bildquelle hat gerade zu viele Anfragen. Versuch es später erneut.');
    throw new HttpError(502, 'Die Bildquelle antwortet gerade nicht.');
  }
}

async function readBody(response: Response, limit: number, tooLarge: HttpError): Promise<Buffer> {
  if (Number(response.headers.get('content-length')) > limit) {
    await response.body?.cancel();
    throw tooLarge;
  }
  if (!response.body) throw new HttpError(502, 'Die Bildquelle hat keine Daten geschickt.');

  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) return Buffer.concat(chunks, size);
      size += value.byteLength;
      if (size > limit) {
        await reader.cancel();
        throw tooLarge;
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }
}

function label(value: unknown, length: number): string {
  return typeof value === 'string' ? value.trim().slice(0, length) : '';
}

function dimension(value: unknown): number | null {
  return typeof value === 'number' && Number.isSafeInteger(value) && value > 0 ? value : null;
}

function trimImage(value: unknown) {
  if (!value || typeof value !== 'object') return [];
  const item = value as Record<string, unknown>;
  const id = label(item.id, 100);
  const title = label(item.title, 180);
  const full = allowedUrl(item.url);
  const thumb = allowedUrl(item.thumbnail) ?? full;
  const license = label(item.license, 20).toUpperCase();
  // A cover crops the photo and may add text, so exclude NoDerivatives results.
  if (!id || !thumb || !license || license.endsWith('-ND')) return [];

  const version = label(item.license_version, 10);
  const licenseName = license === 'CC0' || license === 'PDM' ? license : `CC ${license.replaceAll('-', ' ')}`;
  return [{
    id,
    title,
    thumb: thumb.href,
    full: (full ?? thumb).href,
    creator: label(item.creator, 180),
    license: [licenseName, version].filter(Boolean).join(' '),
    landing: httpsUrl(item.foreign_landing_url)?.href ?? `https://openverse.org/image/${encodeURIComponent(id)}`,
    width: dimension(item.width),
    height: dimension(item.height),
  }];
}

async function search(query: string, signal: AbortSignal): Promise<Response> {
  const url = new URL(SEARCH_URL);
  url.search = new URLSearchParams({ q: query, page_size: '20', license_type: 'all-cc' }).toString();
  const response = await fetchUpstream(url, signal, 'application/json');
  const bytes = await readBody(response, SEARCH_BYTES, new HttpError(502, 'Die Bildsuche hat zu viele Daten geschickt.'));
  const data = JSON.parse(bytes.toString('utf8')) as { results?: unknown };
  if (!Array.isArray(data?.results)) throw new HttpError(502, 'Die Bildsuche hat ungültige Daten geschickt.');
  return json(data.results.slice(0, 20).flatMap(trimImage));
}

async function image(value: string, signal: AbortSignal): Promise<Response> {
  const url = allowedUrl(value);
  if (!url) throw new HttpError(400, 'Diese Bildquelle ist hier nicht verfügbar.');

  const response = await fetchUpstream(url, signal, 'image/jpeg, image/png, image/webp');
  const contentType = response.headers.get('content-type')?.split(';')[0].trim().toLowerCase() ?? '';
  if (!IMAGE_TYPES.has(contentType)) {
    await response.body?.cancel();
    throw new HttpError(415, 'Dieses Bildformat wird nicht unterstützt.');
  }

  const bytes = await readBody(response, IMAGE_BYTES, new HttpError(413, 'Dieses Bild ist größer als 8 MB.'));
  if (!bytes.length) throw new HttpError(502, 'Die Bildquelle hat keine Daten geschickt.');

  // Validate the entire transfer before sending a response. Use a stream for Vercel's body limit.
  return new Response(new Blob([bytes]).stream(), {
    headers: {
      'Content-Type': contentType,
      'Cache-Control': 'private, no-store',
      'X-Content-Type-Options': 'nosniff',
    },
  });
}

export const GET = handler(async (request) => {
  await requireUser(request);
  const params = new URL(request.url).searchParams;
  const query = params.get('q')?.trim() ?? '';
  const source = params.get('u') ?? '';
  if (params.getAll('q').length + params.getAll('u').length !== 1 || (!query && !source) || query.length > 200) {
    throw new HttpError(400, 'Gib einen Suchbegriff oder eine Bildadresse ein.');
  }

  const timeout = AbortSignal.timeout(10_000);
  const signal = AbortSignal.any([request.signal, timeout]);
  try {
    return query ? await search(query, signal) : await image(source, signal);
  } catch (error) {
    if (timeout.aborted) throw new HttpError(504, 'Die Bildquelle braucht zu lange. Versuch es nochmal.');
    if (error instanceof HttpError) throw error;
    throw new HttpError(502, 'Die Bildquelle ist gerade nicht erreichbar.');
  }
});
