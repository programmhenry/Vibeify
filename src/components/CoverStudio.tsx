import { useEffect, useId, useLayoutEffect, useRef, useState, type FormEvent } from 'react';
import { Check, ImageIcon, Loader2, Search } from 'lucide-react';
import { loadImage, searchImages, vibeQuery, wrapCoverTitle, type CoverImage } from '../lib/images';
import { uploadCover } from '../lib/spotify';
import { toast } from '../lib/store';
import { Button, Card, cx, SectionTitle, Segmented } from './ui';

const SIZE = 640;
const INSET = SIZE * 0.07;
const FONT = 'Inter, -apple-system, sans-serif';
const FOCUS = 'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent';
const VIBES = [
  ['Nachts', 'night dark moody'],
  ['Neon', 'neon night lights'],
  ['Sonnenuntergang', 'sunset golden hour'],
  ['Regen', 'rain window moody'],
  ['Natur', 'forest mountain landscape'],
  ['Stadt', 'city lights street'],
  ['Analog', '35mm film grain vintage'],
] as const;

type TitleStyle = 'bottom' | 'center' | 'none';
const TITLE_STYLES: { value: TitleStyle; label: string }[] = [
  { value: 'bottom', label: 'Groß unten' },
  { value: 'center', label: 'Mittig' },
  { value: 'none', label: 'Ohne Text' },
];

function drawCover(canvas: HTMLCanvasElement, image: HTMLImageElement, title: string, style: TitleStyle, shade: boolean, wordmark: boolean) {
  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  const crop = Math.min(image.naturalWidth, image.naturalHeight);
  ctx.fillStyle = '#141416';
  ctx.fillRect(0, 0, SIZE, SIZE);
  ctx.drawImage(image, (image.naturalWidth - crop) / 2, (image.naturalHeight - crop) / 2, crop, crop, 0, 0, SIZE, SIZE);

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

  ctx.fillStyle = '#fff';
  ctx.textAlign = 'left';
  ctx.textBaseline = 'alphabetic';
  if (wordmark) {
    ctx.font = `700 28px ${FONT}`;
    ctx.fillText('vibeify', INSET, SIZE * 0.11);
  }
  if (style === 'none') return;

  const width = SIZE - 2 * INSET;
  let fontSize = SIZE * (style === 'center' ? 0.13 : 0.15);
  let lines: string[] = [];
  const measure = (text: string) => ctx.measureText(text).width;
  for (let attempt = 0; attempt < 8; attempt++) {
    ctx.font = `800 ${fontSize}px ${FONT}`;
    lines = wrapCoverTitle(title, width, measure);
    if (lines.length <= 3 && lines.every((line) => measure(line) <= width)) break;
    if (attempt < 7) fontSize *= 0.85;
  }
  if (lines.length > 3) lines = [...lines.slice(0, 2), lines.slice(2).join(' ')];

  const lineHeight = fontSize * 0.98;
  const centered = style === 'center';
  ctx.textAlign = centered ? 'center' : 'left';
  ctx.textBaseline = centered ? 'middle' : 'alphabetic';
  const firstLineY = centered
    ? SIZE / 2 - (lines.length - 1) * lineHeight / 2
    : SIZE - INSET - (lines.length - 1) * lineHeight;
  lines.forEach((line, i) => ctx.fillText(line, centered ? SIZE / 2 : INSET, firstLineY + i * lineHeight, width));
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

export function CoverStudio({ playlistId, name, onDone }: { playlistId: string; name: string; onDone?: () => void }) {
  const searchId = useId();
  const canvas = useRef<HTMLCanvasElement>(null);
  const uploading = useRef(false);
  const [input, setInput] = useState(() => vibeQuery(name).slice(0, 200));
  const [request, setRequest] = useState(() => ({ query: input }));
  const [search, setSearch] = useState<SearchState>({ kind: 'loading' });
  const [selection, setSelection] = useState<{ photo: CoverImage } | null>(null);
  const [preview, setPreview] = useState<PreviewState>({ kind: 'idle' });
  const [style, setStyle] = useState<TitleStyle>('bottom');
  const [shade, setShade] = useState(true);
  const [wordmark, setWordmark] = useState(false);
  const [busy, setBusy] = useState(false);
  const [uploadError, setUploadError] = useState('');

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
    const font = document.fonts?.load('800 96px Inter', name).catch(() => undefined);
    void Promise.all([loadPreview(selection.photo, controller.signal), font]).then(
      ([image]) => {
        if (!controller.signal.aborted) setPreview({ kind: 'ready', image });
      },
      (error: unknown) => {
        if (!controller.signal.aborted) {
          setPreview({ kind: 'error', message: error instanceof Error ? error.message : 'Das Foto konnte nicht geladen werden.' });
        }
      },
    );
    return () => controller.abort();
  }, [selection, name]);

  useLayoutEffect(() => {
    if (canvas.current && preview.kind === 'ready') {
      drawCover(canvas.current, preview.image, name, style, shade, wordmark);
    }
  }, [name, preview, shade, style, wordmark]);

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

  const select = (photo: CoverImage) => {
    setUploadError('');
    setPreview({ kind: 'loading' });
    setSelection({ photo });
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
                      selected={selection?.photo.id === photo.id}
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
          <div className="relative aspect-square overflow-hidden rounded-2xl bg-line shadow-art">
            <canvas
              ref={canvas}
              width={SIZE}
              height={SIZE}
              role="img"
              aria-label={`Cover-Vorschau für „${name}“`}
              hidden={preview.kind !== 'ready'}
              className="size-full"
            />
            {preview.kind !== 'ready' && (
              <div className="absolute inset-0 grid place-items-center p-5 text-center text-sm text-muted-2">
                {preview.kind === 'loading' ? (
                  <p role="status" className="flex items-center gap-2">
                    <Loader2 className="size-4 animate-spin" aria-hidden="true" />
                    Foto wird geladen …
                  </p>
                ) : preview.kind === 'error' && selection ? (
                  <div className="space-y-3">
                    <p role="alert">{preview.message}</p>
                    <Button size="sm" className={FOCUS} onClick={() => select(selection.photo)}>Foto erneut laden</Button>
                  </div>
                ) : (
                  <p className="flex flex-col items-center gap-2">
                    <ImageIcon className="size-6" aria-hidden="true" />
                    Wähle ein Foto für dein Cover.
                  </p>
                )}
              </div>
            )}
          </div>

          <div className="mt-2 min-h-8 text-xs leading-4 text-muted-2">
            {preview.kind === 'ready' && selection && (
              <a
                href={selection.photo.landing}
                target="_blank"
                rel="noopener noreferrer"
                className={cx('break-words underline-offset-2 hover:underline', FOCUS)}
              >
                Foto: {selection.photo.creator || 'Unbekannt'} · {selection.photo.license} via Openverse
              </a>
            )}
          </div>

          <div role="group" aria-label="Titelstil">
            <Segmented value={style} options={TITLE_STYLES} onChange={setStyle} className="[&_button]:focus-visible:outline-2 [&_button]:focus-visible:-outline-offset-2 [&_button]:focus-visible:outline-accent" />
            <span className="sr-only" aria-live="polite">{TITLE_STYLES.find((option) => option.value === style)?.label}</span>
          </div>

          <div className="my-3 flex flex-wrap gap-x-4 gap-y-1">
            <label className="flex min-h-9 cursor-pointer items-center gap-2 text-sm text-muted-2">
              <input type="checkbox" checked={shade} onChange={(event) => setShade(event.target.checked)} className={cx('size-4 accent-accent', FOCUS)} />
              Dunkler Verlauf
            </label>
            <label className="flex min-h-9 cursor-pointer items-center gap-2 text-sm text-muted-2">
              <input type="checkbox" checked={wordmark} onChange={(event) => setWordmark(event.target.checked)} className={cx('size-4 accent-accent', FOCUS)} />
              Vibeify-Schriftzug
            </label>
          </div>

          <Button
            variant="accent"
            busy={busy}
            disabled={preview.kind !== 'ready'}
            className={cx('w-full', FOCUS)}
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
