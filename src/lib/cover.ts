// Zeichnet ein Playlist-Cover im Vibeify-Look (Farbfläche, Kreis, großer Titel) als JPEG für Spotify.
import type { Palette } from './store';

export async function makeCover(title: string, palette: Palette, size = 640): Promise<string> {
  await document.fonts?.load(`800 ${size * 0.13}px Inter`).catch(() => {});
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const g = c.getContext('2d')!;
  g.fillStyle = palette.bg;
  g.fillRect(0, 0, size, size);
  g.fillStyle = palette.dot;
  g.beginPath();
  g.arc(size * 0.82, size * 0.2, size * 0.42, 0, Math.PI * 2);
  g.fill();

  g.fillStyle = palette.ink;
  g.globalAlpha = 0.85;
  g.font = `700 ${size * 0.045}px Inter, -apple-system, sans-serif`;
  g.fillText('vibeify', size * 0.07, size * 0.11);
  g.globalAlpha = 1;

  // Titel unten links, umbrechen und notfalls verkleinern.
  const words = title.replace(/­/g, '').split(/\s+/);
  let fontSize = size * 0.15;
  let lines: string[] = [];
  const maxW = size * 0.86;
  for (let tries = 0; tries < 6; tries++) {
    g.font = `800 ${fontSize}px Inter, -apple-system, sans-serif`;
    lines = [];
    let line = '';
    for (const w of words) {
      const next = line ? `${line} ${w}` : w;
      if (g.measureText(next).width > maxW && line) {
        lines.push(line);
        line = w;
      } else line = next;
    }
    lines.push(line);
    const widest = Math.max(...lines.map((l) => g.measureText(l).width));
    if (lines.length <= 3 && widest <= maxW) break;
    fontSize *= 0.85;
  }
  const lh = fontSize * 0.98;
  lines.forEach((l, i) => g.fillText(l, size * 0.07, size * 0.93 - (lines.length - 1 - i) * lh));

  // Spotify nimmt höchstens 256 KB (Base64). Notfalls Qualität senken.
  for (const q of [0.86, 0.75, 0.6, 0.45]) {
    const b64 = c.toDataURL('image/jpeg', q).split(',')[1];
    if (b64.length <= 250_000) return b64;
  }
  return c.toDataURL('image/jpeg', 0.3).split(',')[1];
}
