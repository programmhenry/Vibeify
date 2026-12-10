import { useEffect, useId, useLayoutEffect, useRef, useState, type FormEvent, type PointerEvent } from 'react';
import { Check, Dices, ImageIcon, Loader2, RotateCcw, Search, Upload } from 'lucide-react';
import { clamp01, cropRect, loadImage, PHOTO_FILTERS, searchImages, vibeQuery, wrapCoverTitle, type CoverImage, type PhotoFilter } from '../lib/images';
import { uploadCover } from '../lib/spotify';
import { toast } from '../lib/store';
import { Button, Card, cx, SectionTitle, Segmented } from './ui';

const SIZE = 640;
const INSET = SIZE * 0.07;
const FONT = 'Inter, -apple-system, sans-serif';
const FOCUS = 'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent';
const VIBES = [
  ['Nachts', 'dark night'],
  ['Neon', 'neon'],
  ['Sonnenuntergang', 'sunset golden'],
  ['Regen', 'rain window'],
  ['Natur', 'nature'],
  ['Stadt', 'night city'],
  ['Analog', 'film analog'],
] as const;

type TitleStyle = 'bottom' | 'center' | 'none';
const TITLE_STYLES: { value: TitleStyle; label: string }[] = [
  { value: 'bottom', label: 'Groß unten' },
  { value: 'center', label: 'Mittig' },
  { value: 'none', label: 'Ohne Text' },
];

type FontStyle = 'bold' | 'light' | 'mono' | 'classic';
const FONT_STYLES: { value: FontStyle; label: string }[] = [
  { value: 'bold', label: 'Fett' },
  { value: 'light', label: 'Leicht' },
  { value: 'mono', label: 'Mono' },
  { value: 'classic', label: 'Klassisch' },
];
const FONT_SPECS: Record<FontStyle, { family: string; weight: string; italic: boolean; upper: boolean; spacing: number; line: number }> = {
  bold: { family: FONT, weight: '800', italic: false, upper: false, spacing: 0, line: 0.98 },
  light: { family: FONT, weight: '300', italic: false, upper: true, spacing: 0.06, line: 1.1 },
  mono: { family: 'ui-monospace, SFMono-Regular, Menlo, monospace', weight: '700', italic: false, upper: false, spacing: 0, line: 1.05 },
  classic: { family: 'Georgia, "Times New Roman", serif', weight: '700', italic: true, upper: false, spacing: 0, line: 1.02 },
};

type TextColor = 'white' | 'black' | 'accent' | 'yellow';
const TEXT_COLORS: { value: TextColor; label: string; hex: string }[] = [
  { value: 'white', label: 'Weiß', hex: '#ffffff' },
  { value: 'black', label: 'Schwarz', hex: '#0b0b0d' },
  { value: 'accent', label: 'Akzent', hex: '#5146FF' },
  { value: 'yellow', label: 'Gelb', hex: '#D8FF3E' },
];

type Panel = 'text' | 'look';
const PANELS: { value: Panel; label: string }[] = [
  { value: 'text', label: 'Text' },
  { value: 'look', label: 'Foto & Look' },
];

interface Design {
  title: string;
  subtitle: string;
  style: TitleStyle;
  font: FontStyle;
  color: TextColor;
  filter: PhotoFilter;
  zoom: number;
  focusX: number;
  focusY: number;
  shade: boolean;
  wordmark: boolean;
}

let noiseTile: HTMLCanvasElement | null = null;
function grainTile(): HTMLCanvasElement | null {
  if (noiseTile) return noiseTile;
  const tile = document.createElement('canvas');
  tile.width = tile.height = 256;
  const ctx = tile.getContext('2d');
  if (!ctx) return null;
  const data = ctx.createImageData(256, 256);
  let seed = 1234567;
  for (let i = 0; i < data.data.length; i += 4) {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    const v = seed >>> 24;
    data.data[i] = data.data[i + 1] = data.data[i + 2] = v;
    data.data[i + 3] = 255;
  }
  ctx.putImageData(data, 0, 0);
  return (noiseTile = tile);
}

function accentHex(): string {
  const value = getComputedStyle(document.documentElement).getPropertyValue('--color-accent').trim();
  return /^#[0-9a-f]{3,8}$/i.test(value) ? value : '#5146FF';
}

function drawCover(canvas: HTMLCanvasElement, image: HTMLImageElement, d: Design) {
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  const { style, shade, wordmark } = d;

  const preset = PHOTO_FILTERS.find((f) => f.value === d.filter) ?? PHOTO_FILTERS[0];
  const crop = cropRect(image.naturalWidth, image.naturalHeight, d.zoom, d.focusX, d.focusY);
  ctx.fillStyle = '#141416';
  ctx.fillRect(0, 0, SIZE, SIZE);
  ctx.save();
  ctx.filter = preset.css;
  ctx.drawImage(image, crop.sx, crop.sy, crop.size, crop.size, 0, 0, SIZE, SIZE);
  ctx.restore();
  ctx.filter = 'none';

  if (preset.grain) {
    const tile = grainTile();
    if (tile) {
      ctx.save();
      ctx.globalCompositeOperation = 'overlay';
      ctx.globalAlpha = preset.grain / 100;
      ctx.fillStyle = ctx.createPattern(tile, 'repeat') ?? '#808080';
      ctx.fillRect(0, 0, SIZE, SIZE);
      ctx.restore();
    }
  }

  if (shade) {
    const gradient = ctx.createLinearGradient(0, 0, 0, SIZE);
    gradient.addColorStop(0, wordmark ? 'rgba(0,0,0,0.46)' : 'transparent');
    if (style === 'center') {
      gradient.addColorStop(0.5, 'rgba(0,0,0,0.58)');
      gradient.addColorStop(1, 'rgba(0,0,0,0.12)');
    } else {
      gradient.addColorStop(0.32, 'transparent');
      gradient.addColorStop(1, 'rgba(0,0,0,0.78)');
    }
    ctx.fillStyle = gradient;
    ctx.fillRect(0, 0, SIZE, SIZE);
  }

  const color = d.color === 'accent' ? accentHex() : (TEXT_COLORS.find((c) => c.value === d.color)?.hex ?? '#fff');
  const spec = FONT_SPECS[d.font];
  const setSpacing = (px: number) => {
    if ('letterSpacing' in ctx) (ctx as CanvasRenderingContext2D & { letterSpacing: string }).letterSpacing = `${px}px`;
  };

  ctx.fillStyle = '#fff';
  ctx.textAlign = 'left';
  ctx.textBaseline = 'alphabetic';
  setSpacing(0);
  if (wordmark) {
    ctx.font = `700 28px ${FONT}`;
    ctx.fillText('vibeify', INSET, SIZE * 0.11);
  }
  if (style === 'none') return;

  ctx.fillStyle = color;
  const width = SIZE - 2 * INSET;
  const text = spec.upper ? d.title.toUpperCase() : d.title;
  let fontSize = SIZE * (style === 'center' ? 0.13 : 0.15) * (spec.upper ? 0.82 : 1);
  let lines: string[] = [];
  const measure = (t: string) => ctx.measureText(t).width;
  for (let attempt = 0; attempt < 8; attempt++) {
    ctx.font = `${spec.italic ? 'italic ' : ''}${spec.weight} ${fontSize}px ${spec.family}`;
    setSpacing(fontSize * spec.spacing);
    lines = wrapCoverTitle(text, width, measure);
    if (lines.length <= 3 && lines.every((line) => measure(line) <= width)) break;
    if (attempt < 7) fontSize *= 0.85;
  }
  if (lines.length > 3) lines = [...lines.slice(0, 2), lines.slice(2).join(' ')];

  const lineHeight = fontSize * spec.line;
  const centered = style === 'center';
  const sub = d.subtitle.trim();
  const subSize = SIZE * 0.042;
  const subGap = sub ? subSize * 1.9 : 0;

  ctx.textAlign = centered ? 'center' : 'left';
  ctx.textBaseline = centered ? 'middle' : 'alphabetic';
  const firstLineY = centered
    ? SIZE / 2 - (lines.length - 1) * lineHeight / 2 - subGap / 2
    : SIZE - INSET - subGap - (lines.length - 1) * lineHeight;
  lines.forEach((line, i) => ctx.fillText(line, centered ? SIZE / 2 : INSET, firstLineY + i * lineHeight, width));

  if (sub) {
    ctx.font = `${spec.italic ? 'italic ' : ''}${spec.upper ? '400' : '600'} ${subSize}px ${spec.family}`;
    setSpacing(subSize * 0.08);
    ctx.globalAlpha = 0.88;
    ctx.textBaseline = 'alphabetic';
    const y = centered ? firstLineY + (lines.length - 1) * lineHeight + lineHeight / 2 + subSize * 1.5 : SIZE - INSET;
    ctx.fillText(spec.upper ? sub.toUpperCase() : sub, centered ? SIZE / 2 : INSET, y, width);
    ctx.globalAlpha = 1;
  }
  setSpacing(0);
}

function exportJpeg(canvas: HTMLCanvasElement): string {
  for (const quality of [0.86, 0.75, 0.6, 0.45, 0.3, 0.2, 0.1]) {
    const data = canvas.toDataURL('image/jpeg', quality);
    const prefix = 'data:image/jpeg;base64,';
    if (data.startsWith(prefix) && data.length - prefix.length <= 250_000) {
      return data.slice(prefix.length);
    }
  }
  throw new Error('Das Cover konnte nicht als JPEG gespeichert werden.');
}

async function loadPreview(photo: CoverImage, signal: AbortSignal) {
  try {
    return await loadImage(photo.full, signal);
  } catch (error) {
    if (signal.aborted || photo.full === photo.thumb) throw error;
    return loadImage(photo.thumb, signal);
  }
}

function PhotoTile({ photo, selected, onSelect }: { photo: CoverImage; selected: boolean; onSelect: () => void }) {
  const [unavailable, setUnavailable] = useState(false);
  const title = photo.title || 'Foto ohne Titel';
  return (
    <button
      type="button"
      aria-label={title}
      aria-pressed={selected}
      title={title}
      onClick={onSelect}
      className={cx(
        'relative grid aspect-square min-w-0 place-items-center overflow-hidden rounded-xl bg-line text-muted transition hover:brightness-95 active:scale-95',
        FOCUS,
      )}
    >
      <ImageIcon className="size-5" aria-hidden="true" />
      {!unavailable && (
        <img
          src={photo.thumb}
          alt=""
          loading="lazy"
          decoding="async"
          referrerPolicy="no-referrer"
          onError={() => setUnavailable(true)}
          className="absolute inset-0 size-full object-cover"
        />
      )}
      {selected && (
        <span className="absolute inset-0 rounded-xl ring-2 ring-accent ring-inset">
          <span className="absolute right-1.5 top-1.5 grid size-6 place-items-center rounded-full bg-accent text-white">
            <Check className="size-4" aria-hidden="true" />
          </span>
        </span>
      )}
    </button>
  );
}

type SearchState =
  | { kind: 'loading' }
  | { kind: 'ready'; photos: CoverImage[] }
  | { kind: 'error'; message: string };

type PreviewState =
  | { kind: 'idle' }
  | { kind: 'loading' }
  | { kind: 'ready'; image: HTMLImageElement }
  | { kind: 'error'; message: string };

const FIELD = 'h-11 w-full min-w-0 rounded-xl bg-line px-4 text-base text-ink placeholder:text-muted-2';

async function loadOwnPhoto(file: File): Promise<HTMLImageElement> {
  const url = URL.createObjectURL(file);
  const image = new Image();
  image.src = url;
  try {
    await image.decode();
    return image;
  } catch {
    throw new Error('Dieses Foto konnte nicht geöffnet werden.');
  } finally {
    URL.revokeObjectURL(url);
  }
}

export function CoverStudio({ playlistId, name, onDone }: { playlistId: string; name: string; onDone?: () => void }) {
  const searchId = useId();
  const canvas = useRef<HTMLCanvasElement>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const uploading = useRef(false);
  const drag = useRef<{ x: number; y: number; fx: number; fy: number } | null>(null);
  const [input, setInput] = useState(() => vibeQuery(name).slice(0, 200));
  const [request, setRequest] = useState(() => ({ query: input }));
  const [search, setSearch] = useState<SearchState>({ kind: 'loading' });
  const [selection, setSelection] = useState<{ photo: CoverImage } | null>(null);
  const [own, setOwn] = useState(false);
  const [preview, setPreview] = useState<PreviewState>({ kind: 'idle' });
  const [panel, setPanel] = useState<Panel>('text');
  const [customTitle, setCustomTitle] = useState('');
  const [subtitle, setSubtitle] = useState('');
  const [style, setStyle] = useState<TitleStyle>('bottom');
  const [font, setFont] = useState<FontStyle>('bold');
  const [color, setColor] = useState<TextColor>('white');
  const [filter, setFilter] = useState<PhotoFilter>('original');
  const [zoom, setZoom] = useState(1);
  const [focus, setFocus] = useState({ x: 0.5, y: 0.5 });
  const [shade, setShade] = useState(true);
  const [wordmark, setWordmark] = useState(false);
  const [fontsReady, setFontsReady] = useState(0);
  const [busy, setBusy] = useState(false);
  const [uploadError, setUploadError] = useState('');

  const title = customTitle.trim() || name;

  useEffect(() => {
    const controller = new AbortController();
    void searchImages(request.query, controller.signal).then(
      (photos) => {
        if (!controller.signal.aborted) setSearch({ kind: 'ready', photos });
      },
      (error: unknown) => {
        if (!controller.signal.aborted) {
          setSearch({ kind: 'error', message: error instanceof Error ? error.message : 'Die Suche ist fehlgeschlagen.' });
        }
      },
    );
    return () => controller.abort();
  }, [request]);

  useEffect(() => {
    if (!selection) return;
    const controller = new AbortController();
    void loadPreview(selection.photo, controller.signal).then(
      (image) => {
        if (!controller.signal.aborted) setPreview({ kind: 'ready', image });
      },
      (error: unknown) => {
        if (!controller.signal.aborted) {
          setPreview({ kind: 'error', message: error instanceof Error ? error.message : 'Das Foto konnte nicht geladen werden.' });
        }
      },
    );
    return () => controller.abort();
  }, [selection]);

  useEffect(() => {
    let live = true;
    const specs = ['800 96px Inter', '300 96px Inter', '700 28px Inter'];
    void Promise.all(specs.map((spec) => document.fonts?.load(spec, title).catch(() => undefined))).then(() => {
      if (live) setFontsReady((n) => n + 1);
    });
    return () => {
      live = false;
    };
  }, [title, font]);

  useLayoutEffect(() => {
    if (canvas.current && preview.kind === 'ready') {
      drawCover(canvas.current, preview.image, {
        title, subtitle, style, font, color, filter, zoom, focusX: focus.x, focusY: focus.y, shade, wordmark,
      });
    }
  }, [preview, title, subtitle, style, font, color, filter, zoom, focus, shade, wordmark, fontsReady]);

  const resetCrop = () => {
    setZoom(1);
    setFocus({ x: 0.5, y: 0.5 });
  };

  const startSearch = (query: string) => {
    const trimmed = query.trim();
    if (!trimmed) return;
    setInput(trimmed);
    setSearch({ kind: 'loading' });
    setRequest({ query: trimmed });
  };

  const submitSearch = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    startSearch(input);
  };

  const randomVibe = () => {
    const others = VIBES.filter(([, query]) => query !== request.query);
    const [, query] = others[Math.floor(Math.random() * others.length)];
    startSearch(query);
  };

  const select = (photo: CoverImage) => {
    setUploadError('');
    setOwn(false);
    resetCrop();
    setPreview({ kind: 'loading' });
    setSelection({ photo });
  };

  const pickFile = async (file: File | undefined) => {
    if (!file) return;
    if (!file.type.startsWith('image/')) {
      setUploadError('Bitte wähle eine Bilddatei.');
      return;
    }
    setUploadError('');
    setPreview({ kind: 'loading' });
    try {
      const image = await loadOwnPhoto(file);
      setSelection(null);
      setOwn(true);
      resetCrop();
      setPreview({ kind: 'ready', image });
    } catch (error) {
      setPreview({ kind: 'error', message: error instanceof Error ? error.message : 'Das Foto konnte nicht geöffnet werden.' });
    }
  };

  const onPointerDown = (event: PointerEvent<HTMLDivElement>) => {
    if (preview.kind !== 'ready') return;
    event.currentTarget.setPointerCapture(event.pointerId);
    drag.current = { x: event.clientX, y: event.clientY, fx: focus.x, fy: focus.y };
  };

  const onPointerMove = (event: PointerEvent<HTMLDivElement>) => {
    const start = drag.current;
    if (!start || preview.kind !== 'ready') return;
    const { naturalWidth: w, naturalHeight: h } = preview.image;
    const { size } = cropRect(w, h, zoom, 0.5, 0.5);
    const scale = size / event.currentTarget.clientWidth;
    const dx = -(event.clientX - start.x) * scale;
    const dy = -(event.clientY - start.y) * scale;
    setFocus({
      x: w - size > 0.5 ? clamp01(start.fx + dx / (w - size)) : start.fx,
      y: h - size > 0.5 ? clamp01(start.fy + dy / (h - size)) : start.fy,
    });
  };

  const endDrag = () => {
    drag.current = null;
  };

  const save = async () => {
    if (!canvas.current || preview.kind !== 'ready' || uploading.current) return;
    uploading.current = true;
    setBusy(true);
    setUploadError('');
    try {
      await uploadCover(playlistId, exportJpeg(canvas.current));
    } catch (error) {
      setUploadError(error instanceof Error ? error.message : 'Das Cover konnte nicht hochgeladen werden.');
      return;
    } finally {
      uploading.current = false;
      setBusy(false);
    }
    toast('Dein neues Cover ist gespeichert.', { tone: 'ok' });
    onDone?.();
  };

  const segClass = '[&_button]:focus-visible:outline-2 [&_button]:focus-visible:-outline-offset-2 [&_button]:focus-visible:outline-accent';
  const ready = preview.kind === 'ready';

  return (
    <Card className="p-4 sm:p-6 md:p-8">
      <SectionTitle>Cover-Studio</SectionTitle>
      <div className="grid gap-6 lg:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)] lg:gap-8">
        <div className="min-w-0">
          <form onSubmit={submitSearch} role="search" aria-label="Coverfotos" className="flex items-center gap-2">
            <label htmlFor={searchId} className="sr-only">Fotos suchen</label>
            <input
              id={searchId}
              type="search"
              value={input}
              onChange={(event) => setInput(event.target.value)}
              placeholder="Fotos suchen"
              maxLength={200}
              className={cx('h-11 min-w-0 flex-1 rounded-full bg-line px-4 text-base text-ink placeholder:text-muted-2', FOCUS)}
            />
            <Button type="submit" variant="dark" disabled={!input.trim()} className={cx('shrink-0 max-sm:px-3', FOCUS)}>
              <Search className="size-4" aria-hidden="true" />
              Suchen
            </Button>
          </form>

          <div className="mt-3 flex flex-wrap gap-2" role="group" aria-label="Stimmungen">
            {VIBES.map(([label, query]) => (
              <Button
                key={label}
                size="sm"
                variant={request.query === query ? 'dark' : 'soft'}
                aria-pressed={request.query === query}
                className={FOCUS}
                onClick={() => startSearch(query)}
              >
                {label}
              </Button>
            ))}
            <Button size="sm" variant="soft" className={FOCUS} onClick={randomVibe}>
              <Dices className="size-4" aria-hidden="true" />
              Zufälliger Vibe
            </Button>
          </div>

          <div className="mt-3">
            <input
              ref={fileInput}
              type="file"
              accept="image/*"
              className="sr-only"
              tabIndex={-1}
              aria-label="Eigenes Foto auswählen"
              onChange={(event) => {
                void pickFile(event.target.files?.[0]);
                event.target.value = '';
              }}
            />
            <Button size="sm" variant="soft" className={FOCUS} onClick={() => fileInput.current?.click()}>
              <Upload className="size-4" aria-hidden="true" />
              Eigenes Foto hochladen
            </Button>
          </div>

          <div className="mt-4 h-52 overflow-y-auto overscroll-contain px-1 py-1 sm:h-72 lg:h-96">
            {search.kind === 'loading' && (
              <div className="grid h-full place-items-center">
                <p role="status" className="flex items-center gap-2 text-sm text-muted-2">
                  <Loader2 className="size-4 animate-spin" aria-hidden="true" />
                  Fotos werden gesucht …
                </p>
              </div>
            )}
            {search.kind === 'error' && (
              <div className="flex h-full flex-col items-center justify-center gap-3 text-center">
                <p role="alert" className="text-sm text-muted-2">{search.message}</p>
                <Button variant="soft" size="sm" className={FOCUS} onClick={() => startSearch(request.query)}>Erneut suchen</Button>
              </div>
            )}
            {search.kind === 'ready' && (
              search.photos.length ? (
                <div className="grid grid-cols-3 gap-2 sm:grid-cols-5 lg:grid-cols-4 xl:grid-cols-5">
                  {search.photos.map((photo) => (
                    <PhotoTile
                      key={photo.id}
                      photo={photo}
                      selected={!own && selection?.photo.id === photo.id}
                      onSelect={() => select(photo)}
                    />
                  ))}
                </div>
              ) : (
                <p role="status" className="grid h-full place-items-center text-center text-sm text-muted-2">
                  Keine Fotos gefunden. Probier einen anderen Suchbegriff.
                </p>
              )
            )}
          </div>
        </div>

        <div className="mx-auto w-full max-w-[390px] min-w-0">
          <div
            className={cx('relative aspect-square touch-none overflow-hidden rounded-2xl bg-line shadow-art', ready && 'cursor-grab active:cursor-grabbing')}
            onPointerDown={onPointerDown}
            onPointerMove={onPointerMove}
            onPointerUp={endDrag}
            onPointerCancel={endDrag}
          >
            <canvas
              ref={canvas}
              width={SIZE}
              height={SIZE}
              role="img"
              aria-label={`Cover-Vorschau für „${title}“`}
              hidden={!ready}
              className="size-full select-none"
            />
            {!ready && (
              <div className="absolute inset-0 grid place-items-center p-5 text-center text-sm text-muted-2">
                {preview.kind === 'loading' ? (
                  <p role="status" className="flex items-center gap-2">
                    <Loader2 className="size-4 animate-spin" aria-hidden="true" />
                    Foto wird geladen …
                  </p>
                ) : preview.kind === 'error' ? (
                  <div className="space-y-3">
                    <p role="alert">{preview.message}</p>
                    {selection && !own && <Button size="sm" className={FOCUS} onClick={() => select(selection.photo)}>Foto erneut laden</Button>}
                  </div>
                ) : (
                  <p className="flex flex-col items-center gap-2">
                    <ImageIcon className="size-6" aria-hidden="true" />
                    Wähle ein Foto oder lade ein eigenes hoch.
                  </p>
                )}
              </div>
            )}
          </div>

          <div className="mt-2 min-h-8 text-xs leading-4 text-muted-2">
            {ready && !own && selection && (
              <a
                href={selection.photo.landing}
                target="_blank"
                rel="noopener noreferrer"
                className={cx('break-words underline-offset-2 hover:underline', FOCUS)}
              >
                Foto: {selection.photo.creator || 'Unbekannt'} · {selection.photo.license} via Openverse
              </a>
            )}
            {ready && own && <span>Dein eigenes Foto</span>}
          </div>

          <div className="mb-3 flex items-center gap-3">
            <label htmlFor={`${searchId}-zoom`} className="shrink-0 text-sm text-muted-2">Zoom</label>
            <input
              id={`${searchId}-zoom`}
              type="range"
              min={1}
              max={2}
              step={0.01}
              value={zoom}
              disabled={!ready}
              onChange={(event) => setZoom(Number(event.target.value))}
              className={cx('h-9 min-w-0 flex-1 accent-accent', FOCUS)}
            />
            <Button size="sm" variant="soft" disabled={!ready || (zoom === 1 && focus.x === 0.5 && focus.y === 0.5)} aria-label="Ausschnitt zurücksetzen" className={cx('shrink-0', FOCUS)} onClick={resetCrop}>
              <RotateCcw className="size-4" aria-hidden="true" />
            </Button>
          </div>
          <p className="-mt-2 mb-3 text-xs text-muted-2">Zieh das Foto in der Vorschau, um den Ausschnitt zu verschieben.</p>

          <Segmented value={panel} options={PANELS} onChange={setPanel} className={segClass} />

          {panel === 'text' ? (
            <div className="mt-3 space-y-3">
              <input
                type="text"
                value={customTitle}
                onChange={(event) => setCustomTitle(event.target.value)}
                placeholder={name}
                maxLength={80}
                aria-label="Titel auf dem Cover"
                className={cx(FIELD, FOCUS)}
              />
              <input
                type="text"
                value={subtitle}
                onChange={(event) => setSubtitle(event.target.value)}
                placeholder="Untertitel, z. B. Dezember 2026"
                maxLength={60}
                aria-label="Untertitel"
                className={cx(FIELD, FOCUS)}
              />
              <div role="group" aria-label="Titelposition">
                <Segmented value={style} options={TITLE_STYLES} onChange={setStyle} className={segClass} />
              </div>
              <div role="group" aria-label="Schrift">
                <Segmented value={font} options={FONT_STYLES} onChange={setFont} className={segClass} />
              </div>
              <div role="radiogroup" aria-label="Textfarbe" className="flex flex-wrap items-center gap-2">
                {TEXT_COLORS.map((option) => {
                  const hex = option.value === 'accent' ? 'var(--color-accent)' : option.hex;
                  return (
                    <button
                      key={option.value}
                      type="button"
                      role="radio"
                      aria-checked={color === option.value}
                      onClick={() => setColor(option.value)}
                      className={cx(
                        'flex h-9 items-center gap-2 rounded-full px-3 text-[13px] transition',
                        color === option.value ? 'bg-ink font-semibold text-white' : 'bg-line font-medium text-muted-2',
                        FOCUS,
                      )}
                    >
                      <span className="size-4 rounded-full ring-1 ring-black/15" style={{ background: hex }} aria-hidden="true" />
                      {option.label}
                    </button>
                  );
                })}
              </div>
            </div>
          ) : (
            <div className="mt-3 space-y-3">
              <div role="group" aria-label="Fotofilter" className="flex flex-wrap gap-2">
                {PHOTO_FILTERS.map((option) => (
                  <Button
                    key={option.value}
                    size="sm"
                    variant={filter === option.value ? 'dark' : 'soft'}
                    aria-pressed={filter === option.value}
                    className={FOCUS}
                    onClick={() => setFilter(option.value)}
                  >
                    {option.label}
                  </Button>
                ))}
              </div>
              <div className="flex flex-wrap gap-x-4 gap-y-1">
                <label className="flex min-h-9 cursor-pointer items-center gap-2 text-sm text-muted-2">
                  <input type="checkbox" checked={shade} onChange={(event) => setShade(event.target.checked)} className={cx('size-4 accent-accent', FOCUS)} />
                  Dunkler Verlauf
                </label>
                <label className="flex min-h-9 cursor-pointer items-center gap-2 text-sm text-muted-2">
                  <input type="checkbox" checked={wordmark} onChange={(event) => setWordmark(event.target.checked)} className={cx('size-4 accent-accent', FOCUS)} />
                  Vibeify-Schriftzug
                </label>
              </div>
            </div>
          )}

          <Button
            variant="accent"
            busy={busy}
            disabled={!ready}
            className={cx('mt-4 w-full', FOCUS)}
            onClick={() => void save()}
          >
            {busy ? 'Cover wird übernommen …' : 'Als Cover übernehmen'}
          </Button>
          {uploadError && <p role="alert" className="mt-2 text-sm text-muted-2">{uploadError}</p>}
        </div>
      </div>
    </Card>
  );
}
