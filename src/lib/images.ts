import { accessToken } from './auth';

export interface CoverImage {
  id: string;
  title: string;
  thumb: string;
  full: string;
  creator: string;
  license: string;
  landing: string;
  width: number | null;
  height: number | null;
}

async function imageRequest(params: URLSearchParams, signal?: AbortSignal): Promise<Response> {
  const token = await accessToken();
  const response = await fetch(`/api/img?${params}`, {
    headers: { Authorization: `Bearer ${token}` },
    signal,
  }).catch(() => {
    signal?.throwIfAborted();
    throw new Error('Die Bildquelle ist gerade nicht erreichbar.');
  });
  if (!response.ok) {
    const data = await response.json().catch(() => null);
    throw new Error(typeof data?.error === 'string' ? data.error : 'Die Bildquelle ist gerade nicht erreichbar.');
  }
  return response;
}

export async function searchImages(query: string, signal?: AbortSignal): Promise<CoverImage[]> {
  const response = await imageRequest(new URLSearchParams({ q: query.trim() }), signal);
  const data = await response.json().catch(() => null);
  signal?.throwIfAborted();
  if (!Array.isArray(data)) throw new Error('Die Bildsuche hat ungültige Daten geschickt.');
  return data;
}

export async function loadImage(url: string, signal?: AbortSignal): Promise<HTMLImageElement> {
  const response = await imageRequest(new URLSearchParams({ u: url }), signal);
  const blob = await response.blob();
  signal?.throwIfAborted();

  const objectUrl = URL.createObjectURL(blob);
  const image = new Image();
  image.decoding = 'async';
  image.src = objectUrl;
  try {
    await image.decode().catch(() => {
      throw new Error('Das Foto konnte nicht geöffnet werden.');
    });
    signal?.throwIfAborted();
    return image;
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

export function vibeQuery(name: string): string {
  const title = name.trim();
  if (/gym/i.test(title)) return 'gym dark';
  if (/cruis|driv/i.test(title)) return 'night drive';
  if (/winter|dezember/i.test(title)) return 'winter lights';
  if (/\bsad\b|herz/i.test(title)) return 'rain window';
  // Openverse verknüpft Wörter mit UND – kurze Suchen liefern mehr Treffer.
  return title || 'aesthetic';
}

export function wrapCoverTitle(title: string, maxWidth: number, measure: (text: string) => number): string[] {
  const words = title.replace(/\u00ad/g, '').trim().split(/\s+/).filter(Boolean);
  const lines: string[] = [];
  let line = '';
  for (const word of words) {
    const next = line ? `${line} ${word}` : word;
    if (line && measure(next) > maxWidth) {
      lines.push(line);
      line = word;
    } else {
      line = next;
    }
  }
  if (line) lines.push(line);
  return lines;
}
