import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion, useMotionValue, useTransform, type PanInfo } from 'framer-motion';
import { Check, ChevronRight, FastForward, Flame, Heart, Play, Plus, RotateCcw, X } from 'lucide-react';
import { dailySurprise } from '../engine/auto';
import type { Track } from '../engine/types';
import { songKey } from '../engine/cleanup';
import { NO_DEVICE, previewTrack, usePreviewId } from '../lib/preview';
import { DISCOVER_STAGES, discoveries, engineInput, getState, like, markGuide, markNope, toast, toggleBanger, useStore, type DiscoverMode } from '../lib/store';
import { isAiLimit } from '../lib/ai';
import { tracker, type ProgressInfo, type StageDef } from '../lib/progress';
import { appendItems, playlistSnapshot, playlistTracks, replaceItems } from '../lib/spotify';
import { go } from '../lib/router';
import { CLASSIC_WORLDS, personalClassics, scoutClassics } from '../lib/trends';
import { markSeen, unmarkSeen, wasSeen } from '../lib/seen';
import { PlaylistPicker, rememberTarget, useOwnPlaylists, type Target } from '../components/PlaylistPicker';
import { Button, LoadingProgress, Segmented, Toggle, cx } from '../components/ui';

type Source = DiscoverMode | 'forgotten' | 'more' | 'classics';
interface Card {
  track: Track;
  why: string;
  kind: 'tiktok' | 'new' | 'similar' | 'forgotten' | 'classic';
}
type Verdict = 'nope' | 'like' | 'banger';

const KIND_LABEL: Record<Card['kind'], string> = {
  tiktok: 'TikTok-Trend',
  new: 'Neu erschienen',
  similar: 'Passt zu dir',
  forgotten: 'Aus deinen Likes',
  classic: 'Must-know',
};
const KIND_STYLE: Record<Card['kind'], string> = {
  tiktok: 'bg-viral-soft text-viral',
  new: 'bg-[#E6F7EF] text-[#137A4F]',
  similar: 'bg-accent-soft text-accent-ink',
  forgotten: 'bg-line text-muted-2',
  classic: 'bg-[#FFF3D6] text-[#8A5A00]',
};

const CLASSIC_STAGES: StageDef[] = [{ id: 'read', label: 'Best-of-Listen lesen …', ms: 9_000 }];

// Ziel für „Behalten“ (Likes + diese Playlist), über Besuche hinweg gemerkt.
const TARGET_KEY = 'vibeify.discoverTarget';
const loadTarget = (): Target | null => {
  try {
    const t = JSON.parse(localStorage.getItem(TARGET_KEY) ?? 'null');
    if (t) return t;
    // Übernahme der früheren Swipe-Playlist (z. B. „Q4“).
    const old = JSON.parse(localStorage.getItem('vibeify.swipePlaylist') ?? 'null') as { id?: string; name?: string } | null;
    return old?.id && old.name ? { id: old.id, name: old.name } : null;
  } catch {
    return null;
  }
};
const CLASSICS_KEY = 'vibeify.classics';
interface ClassicsSel {
  world?: string;
  artists: string[];
}

/** Entfernt einen Song nur dann wieder, wenn er noch als letzter drinsteht und nichts Lokales in der Playlist ist. */
async function removeLastIfMine(playlistId: string, uri: string): Promise<boolean> {
  const { uris, unsupported } = await playlistSnapshot(playlistId);
  if (unsupported || uris[uris.length - 1] !== uri || uris.length < 2) return false;
  await replaceItems(playlistId, uris.slice(0, -1));
  return true;
}

export function Discover() {
  const [source, setSource] = useState<Source>('mixed');
  const [cards, setCards] = useState<Card[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<{ text: string; limit: boolean } | null>(null);
  const [progress, setProgress] = useState<ProgressInfo | null>(null);
  const [done, setDone] = useState<{ card: Card; verdict: Verdict; addedTo?: string }[]>([]);
  const [autoplay, setAutoplay] = useState(false);
  const [target, setTargetState] = useState<Target | null>(loadTarget);
  const [picker, setPicker] = useState<'target' | 'extra' | null>(null);
  const [extras, setExtras] = useState<Record<string, string[]>>({}); // Song-Id → Playlists, in denen er zusätzlich gelandet ist
  const [classicsSel, setClassicsSel] = useState<ClassicsSel>(() => {
    try {
      return JSON.parse(localStorage.getItem(CLASSICS_KEY) ?? '') as ClassicsSel;
    } catch {
      return { world: 'us-rap', artists: ['Kanye West', 'Drake', 'Kendrick Lamar'] };
    }
  });
  const [classicsOpen, setClassicsOpen] = useState(true);
  const own = useOwnPlaylists();
  const keptRef = useRef<Track[]>([]);
  const contents = useRef(new Map<string, Promise<Set<string>>>());

  const setTarget = (t: Target | null) => {
    setTargetState(t);
    if (t) {
      localStorage.setItem(TARGET_KEY, JSON.stringify(t));
      rememberTarget(t.id);
    } else localStorage.removeItem(TARGET_KEY);
  };

  /** Holt Karten für eine Quelle – ohne Songs, die du in den letzten Wochen schon bewertet hast. depth > 1 = tiefer graben (Nachladen). */
  const fetchCards = useCallback(async (src: Source, force: boolean, sel: ClassicsSel | undefined, depth: number, steps?: ReturnType<typeof tracker>): Promise<Card[]> => {
    const nope = getState().feedback.nope;
    const fresh = (t: Track) => !nope[t.id] && !wasSeen(t);
    if (src === 'forgotten') {
      const { tracks } = dailySurprise(engineInput(), new Set(), 40 * depth);
      return tracks.filter(fresh).map((t) => ({ track: t, why: `Geliked ${new Date(t.addedAt).getFullYear()}, lange nicht gehört`, kind: 'forgotten' }));
    }
    if (src === 'classics') {
      const s = sel ?? { artists: [] };
      steps?.step('read');
      const world = CLASSIC_WORLDS.find((w) => w.id === s.world);
      const hits = await scoutClassics({ world, artists: s.artists, perArtist: 10 * depth, perWorld: 40 * depth });
      // Was du schon in deinen Likes hast, kennst du – das überspringen.
      const known = new Set(getState().library.map(songKey));
      const unknown = hits.filter((h) => !known.has(songKey(h.track)));
      if (depth === 1 && !unknown.length && hits.length) toast('Alle Klassiker davon hast du schon in deinen Likes.');
      return unknown
        .filter((h) => fresh(h.track))
        .map((h) => ({ track: h.track, why: h.artist ? `in ${h.lists} von ${h.of} Best-of-Listen` : `Klassiker · in ${h.lists} von ${h.of} Listen`, kind: 'classic' }));
    }
    // „Mehr wie Funde“: Ähnliches rund um die Künstler deiner bisherigen Funde.
    const items = src === 'more' ? await discoveries('similar', true, undefined, keptTaste(keptRef.current), steps) : await discoveries(src, force, undefined, undefined, steps);
    return items
      .filter((d) => fresh(d.track))
      .sort(() => Math.random() - 0.5)
      .map((d) => ({ track: d.track, why: d.why, kind: d.kind }));
  }, []);

  const loadId = useRef(0);
  const more = useRef({ busy: false, depth: 1, empty: 0 });
  const load = useCallback(
    async (src: Source, force = false, sel?: ClassicsSel) => {
      const id = ++loadId.current;
      more.current = { busy: false, depth: 1, empty: 0 };
      setLoading(true);
      setError(null);
      setProgress(null);
      const steps = tracker('discover', src === 'classics' ? CLASSIC_STAGES : DISCOVER_STAGES, setProgress);
      try {
        let next = await fetchCards(src, force, sel, 1, steps);
        // Alles aus dem Zwischenspeicher schon gesehen? Dann gleich frisch holen.
        if (!next.length && !force && (src === 'mixed' || src === 'tiktok' || src === 'new' || src === 'similar')) next = await fetchCards(src, true, sel, 1, steps);
        if (id !== loadId.current) return;
        setCards(dedupe(next));
        steps.done();
      } catch (e) {
        steps.stop();
        if (id !== loadId.current) return;
        setError({ text: (e as Error).message, limit: isAiLimit(e) });
        setCards([]);
      } finally {
        if (id === loadId.current) setLoading(false);
      }
    },
    [fetchCards],
  );

  useEffect(() => {
    if (source === 'classics') {
      setCards([]);
      setLoading(false);
      setClassicsOpen(true);
      return;
    }
    void load(source);
  }, [source, load]);

  const startClassics = () => {
    localStorage.setItem(CLASSICS_KEY, JSON.stringify(classicsSel));
    setClassicsOpen(false);
    void load('classics', true, classicsSel);
  };

  const top = cards[0];

  // Im Hintergrund nachladen, sobald nur noch wenige Karten übrig sind.
  useEffect(() => {
    const m = more.current;
    if (loading || error || m.busy || m.empty >= 2 || cards.length > 3 || (source === 'classics' && classicsOpen)) return;
    if (!cards.length && !done.length) return;
    m.busy = true;
    m.depth += 1;
    const id = loadId.current;
    fetchCards(source, true, classicsSel, m.depth)
      .then((extra) => {
        if (id !== loadId.current) return;
        setCards((c) => {
          const merged = dedupe([...c, ...extra]);
          if (merged.length === c.length) m.empty += 1;
          else m.empty = 0;
          return merged;
        });
      })
      .catch(() => {
        m.empty += 1;
      })
      .finally(() => {
        m.busy = false;
      });
  }, [cards.length, loading, error, source, classicsOpen, classicsSel, done.length, fetchCards]);
  const playingId = usePreviewId();
  /** Spielt ab der geschätzten Hook. Nochmal drücken springt 15 s weiter (Shift: zurück). */
  const preview = useCallback(async (card: Card | undefined, dir: 1 | -1 = 1, quiet = false) => {
    if (!card) return;
    if (!(await previewTrack(card.track, dir)) && !quiet) toast(NO_DEVICE);
  }, []);

  useEffect(() => {
    if (autoplay && top) void preview(top, 1, true);
  }, [autoplay, top, preview]);

  /** Legt einen Song in eine Playlist, außer eine Fassung davon ist schon drin. true = neu eingetragen. */
  const addTo = async (playlistId: string, track: Track): Promise<boolean> => {
    if (!contents.current.has(playlistId))
      contents.current.set(
        playlistId,
        playlistTracks(playlistId)
          .then((ts) => new Set(ts.map(songKey)))
          .catch(() => new Set<string>()),
      );
    const inside = await contents.current.get(playlistId)!;
    if (inside.has(songKey(track))) return false;
    await appendItems(playlistId, [track.uri]);
    inside.add(songKey(track));
    return true;
  };

  const [lastVerdict, setLastVerdict] = useState<Verdict>('like');
  const decide = async (verdict: Verdict) => {
    if (!top) return;
    const card = top;
    setLastVerdict(verdict);
    setCards((c) => c.slice(1));
    markSeen(card.track);
    const entry: { card: Card; verdict: Verdict; addedTo?: string } = { card, verdict };
    setDone((d) => [entry, ...d]);
    markGuide({ swiped: (getState().auto.guide?.swiped ?? 0) + 1 });
    try {
      if (verdict === 'nope') {
        markNope(card.track.id);
        return;
      }
      if (card.kind !== 'forgotten') await like([card.track]);
      if (verdict === 'banger' && !getState().feedback.bangers[card.track.id]) toggleBanger(card.track.id);
      if (target && (await addTo(target.id, card.track))) {
        entry.addedTo = target.id;
        setDone((d) => [...d]);
      }
    } catch (e) {
      toast((e as Error).message, { tone: 'error' });
    }
  };

  const undo = async () => {
    const [last, ...rest] = done;
    if (!last) return;
    setDone(rest);
    setCards((c) => [last.card, ...c]);
    unmarkSeen(last.card.track);
    if (last.verdict === 'nope') markNope(last.card.track.id, false);
    if (last.verdict === 'banger' && getState().feedback.bangers[last.card.track.id]) toggleBanger(last.card.track.id);
    if (last.addedTo) {
      const ok = await removeLastIfMine(last.addedTo, last.card.track.uri).catch(() => false);
      if (ok) contents.current.get(last.addedTo)?.then((s) => s.delete(songKey(last.card.track)));
      else toast('Der Song bleibt in der Playlist – dort hat sich inzwischen etwas geändert.');
    }
  };

  /** „Auch in“: aktuellen Song zusätzlich in eine Playlist legen (oder wieder herausnehmen). Karte bleibt. */
  const toggleExtra = async (t: Target) => {
    if (!top) return;
    const id = top.track.id;
    const has = extras[id]?.includes(t.id);
    rememberTarget(t.id);
    try {
      if (has) {
        if (await removeLastIfMine(t.id, top.track.uri)) {
          contents.current.get(t.id)?.then((s) => s.delete(songKey(top.track)));
          setExtras((x) => ({ ...x, [id]: (x[id] ?? []).filter((p) => p !== t.id) }));
        } else toast(`Lässt sich nicht mehr automatisch aus „${t.name}“ nehmen.`);
        return;
      }
      const added = await addTo(t.id, top.track);
      setExtras((x) => ({ ...x, [id]: [...(x[id] ?? []), t.id] }));
      toast(added ? `Auch in „${t.name}“.` : `„${top.track.name}“ ist schon in „${t.name}“.`);
    } catch (e) {
      toast((e as Error).message, { tone: 'error' });
    }
  };

  // Tastatur: ← weg, → behalten, ↑ Banger, ↓/Leertaste anspielen, P auch in …, ⌫ rückgängig.
  const keys = useRef({ decide, undo, preview, top, setPicker });
  keys.current = { decide, undo, preview, top, setPicker };
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement | null;
      if (e.metaKey || e.ctrlKey || e.altKey || el?.closest('input, textarea, select, [contenteditable="true"]')) return;
      const k = keys.current;
      const map: Record<string, () => void> = {
        ArrowLeft: () => void k.decide('nope'),
        ArrowRight: () => void k.decide('like'),
        ArrowUp: () => void k.decide('banger'),
        ArrowDown: () => void k.preview(k.top, e.shiftKey ? -1 : 1),
        ' ': () => void k.preview(k.top, e.shiftKey ? -1 : 1),
        Backspace: () => void k.undo(),
        p: () => k.top && k.setPicker('extra'),
        P: () => k.top && k.setPicker('extra'),
      };
      const fn = map[e.key];
      if (!fn) return;
      e.preventDefault();
      if (!e.repeat) fn();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const kept = useMemo(() => done.filter((d) => d.verdict !== 'nope').map((d) => d.card.track), [done]);
  keptRef.current = kept;
  const inTarget = target ? done.filter((d) => d.addedTo === target.id).length : 0;
  const quick = own.filter((p) => p.id !== target?.id).slice(0, 4);
  const extraIds = top ? (extras[top.track.id] ?? []) : [];
  const showClassicsSetup = source === 'classics' && classicsOpen;

  return (
    <div className="mx-auto flex max-w-[1160px] flex-col px-5 pt-5 md:px-10 md:pt-8 lg:h-[calc(100dvh-72px)] lg:pb-6">
      <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        <h1 className="tight text-[36px] font-extrabold leading-none md:text-[48px]">Entdecken.</h1>
        <div className="no-scrollbar -mx-5 overflow-x-auto px-5 md:mx-0 md:px-0">
          <Segmented
            className="min-w-[600px]"
            value={source}
            onChange={setSource}
            options={[
              { value: 'mixed', label: 'Für dich' },
              { value: 'tiktok', label: 'TikTok' },
              { value: 'new', label: 'Neu' },
              { value: 'similar', label: 'Ähnlich' },
              { value: 'classics', label: 'Klassiker' },
              { value: 'forgotten', label: 'Vergessene' },
              ...(kept.length >= 3 || source === 'more' ? [{ value: 'more' as const, label: 'Mehr wie Funde' }] : []),
            ]}
          />
        </div>
      </div>

      <div className="mt-5 grid min-h-0 flex-1 items-start gap-5 lg:grid-cols-[auto_minmax(0,1fr)] lg:gap-8">
        {/* Karte passt sich der Bildschirmhöhe an, am Desktop ohne Scrollen. */}
        <div className="relative mx-auto aspect-[3/4] w-[min(100%,420px,calc((100dvh-420px)*0.75))] min-w-[200px] lg:w-[min(420px,calc((100dvh-200px)*0.75))]">
          {showClassicsSetup ? (
            <ClassicsSetup sel={classicsSel} onChange={setClassicsSel} onStart={startClassics} />
          ) : loading ? (
            <div className="absolute inset-0 flex flex-col justify-end gap-3 overflow-hidden rounded-[28px] bg-white p-6 shadow-lift">
              <div className="skeleton absolute inset-x-0 top-0 h-[70%]" />
              {source === 'forgotten' ? (
                <span className="relative text-sm font-semibold text-accent">Suche Vergessenes …</span>
              ) : (
                <LoadingProgress p={progress} fallback={source === 'classics' ? 'Best-of-Listen lesen …' : 'Trends und Neuerscheinungen sammeln …'} className="relative" />
              )}
            </div>
          ) : error ? (
            error.limit ? (
              <EmptyCard
                title="KI macht Pause."
                text="Das kostenlose KI-Tageslimit ist für heute verbraucht. Probier „Klassiker“, „TikTok“ oder „Neu“ – die brauchen keine KI."
                action={() => setSource('tiktok')}
                actionLabel="TikTok zeigen"
              />
            ) : (
              <EmptyCard title="Das hat nicht geklappt." text={error.text} action={() => load(source, true, classicsSel)} actionLabel="Nochmal" />
            )
          ) : !top ? (
            <EmptyCard
              title="Alles durch."
              text={source === 'classics' ? 'Wähl ein anderes Genre oder andere Künstler.' : 'Neue Vorschläge holen?'}
              action={() => (source === 'classics' ? setClassicsOpen(true) : load(source, true))}
              actionLabel={source === 'classics' ? 'Auswahl ändern' : 'Neue Vorschläge'}
            />
          ) : (
            <AnimatePresence initial={false} custom={lastVerdict}>
              {cards
                .slice(0, 3)
                .reverse()
                .map((c, i, arr) => (
                  <SwipeCard key={c.track.id} card={c} depth={arr.length - 1 - i} onDecide={decide} custom={lastVerdict} />
                ))}
            </AnimatePresence>
          )}
        </div>

        <div className="relative flex min-w-0 flex-col gap-4">
          <div className="flex items-start justify-center gap-3 lg:justify-start">
            <RoundButton label="Weg" hint="←" onClick={() => decide('nope')} disabled={!top} className="text-muted-2">
              <X className="size-7" strokeWidth={2.4} />
            </RoundButton>
            <RoundButton label={playingId === top?.track.id ? '15 s weiter' : 'Ab der besten Stelle anspielen'} hint="↓" onClick={() => void preview(top)} disabled={!top} small className="text-accent">
              {playingId === top?.track.id ? <FastForward className="size-5" fill="currentColor" /> : <Play className="size-5" fill="currentColor" />}
            </RoundButton>
            <RoundButton label="Banger" hint="↑" onClick={() => decide('banger')} disabled={!top} className="text-loop">
              <Flame className="size-7" fill="currentColor" />
            </RoundButton>
            <RoundButton label="Behalten" hint="→" onClick={() => decide('like')} disabled={!top} className="text-[#1FA971]">
              <Heart className="size-7" fill="currentColor" />
            </RoundButton>
            <RoundButton label="Rückgängig" hint="⌫" onClick={() => void undo()} disabled={!done.length} small className="text-muted">
              <RotateCcw className="size-5" />
            </RoundButton>
          </div>

          {/* Wohin „Behalten“ geht – klar sichtbar und jederzeit änderbar. */}
          <div className="rounded-3xl bg-white p-5 shadow-card">
            <div className="text-[12px] font-semibold uppercase tracking-wider text-muted">Behalten landet in</div>
            <div className="mt-2 flex items-center gap-3">
              <div className="min-w-0 flex-1">
                <div className="truncate text-lg font-bold">{target ? `Likes + „${target.name}“` : 'Deinen Likes'}</div>
                <div className="text-[13px] text-muted">
                  {target ? `${inTarget} ${inTarget === 1 ? 'Song' : 'Songs'} in dieser Runde dazugekommen` : 'Wähl eine Playlist, dann landet jeder Fund auch dort.'}
                </div>
              </div>
              <Button variant={target ? 'white' : 'dark'} onClick={() => setPicker('target')}>
                {target ? 'Ändern' : 'Playlist wählen'}
              </Button>
            </div>
            {target && (
              <div className="mt-3 flex flex-wrap gap-2 text-[13px]">
                <button type="button" onClick={() => go(`/playlist/${target.id}`)} className="inline-flex items-center gap-1 font-semibold text-accent">
                  Darauf aufbauen <ChevronRight className="size-4" />
                </button>
                <span className="text-faint">·</span>
                <button type="button" onClick={() => setTarget(null)} className="font-medium text-muted hover:text-ink">
                  Nur Likes
                </button>
              </div>
            )}
          </div>

          {/* Zusätzlich in weitere Playlists – beliebig viele, die Karte bleibt dabei liegen. */}
          <div className="rounded-3xl bg-white p-5 shadow-card">
            <div className="flex items-baseline justify-between gap-3">
              <div className="text-[12px] font-semibold uppercase tracking-wider text-muted">Diesen Song auch in</div>
              <kbd className="hidden rounded-md bg-line px-1.5 py-0.5 font-sans text-[11px] font-semibold text-muted [@media(hover:hover)]:block">P</kbd>
            </div>
            <div className="mt-3 flex flex-wrap gap-2">
              {quick.map((t) => {
                const on = extraIds.includes(t.id);
                return (
                  <button
                    key={t.id}
                    type="button"
                    disabled={!top}
                    onClick={() => void toggleExtra(t)}
                    aria-pressed={on}
                    className={cx(
                      'inline-flex max-w-[200px] items-center gap-1.5 truncate rounded-full px-3 py-2 text-[13px] font-semibold transition disabled:opacity-40',
                      on ? 'bg-[#1FA971] text-white' : 'bg-[#F2F2F5] hover:bg-accent-soft',
                    )}
                  >
                    {on && <Check className="size-3.5 shrink-0" strokeWidth={3} />}
                    <span className="truncate">{t.name}</span>
                  </button>
                );
              })}
              {extraIds
                .filter((id) => !quick.some((q) => q.id === id))
                .map((id) => (
                  <span key={id} className="inline-flex items-center gap-1.5 rounded-full bg-[#1FA971] px-3 py-2 text-[13px] font-semibold text-white">
                    <Check className="size-3.5" strokeWidth={3} />
                    {own.find((p) => p.id === id)?.name ?? 'Playlist'}
                  </span>
                ))}
              <button type="button" disabled={!top} onClick={() => setPicker('extra')} className="inline-flex items-center gap-1 rounded-full border border-dashed border-faint px-3 py-2 text-[13px] font-semibold text-muted hover:text-ink disabled:opacity-40">
                <Plus className="size-3.5" /> Andere …
              </button>
            </div>
          </div>

          {source === 'classics' && !classicsOpen && (
            <button type="button" onClick={() => setClassicsOpen(true)} className="self-start rounded-full bg-[#FFF3D6] px-4 py-2 text-[13px] font-semibold text-[#8A5A00]">
              Klassiker: {[CLASSIC_WORLDS.find((w) => w.id === classicsSel.world)?.label, ...classicsSel.artists].filter(Boolean).slice(0, 4).join(', ')} · ändern
            </button>
          )}
          <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 px-1 text-[13px] leading-snug text-muted">
            <span>
              <Flame className="-mt-0.5 mr-1 inline size-3.5 text-loop" fill="currentColor" />
              Banger = behalten + öfter in Gym-, Party- und Banger-Mixen. Anspielen startet am Refrain.
            </span>
            <div className="min-w-[190px]">
              <Toggle label="Automatisch anspielen" checked={autoplay} onChange={setAutoplay} />
            </div>
          </div>

          {picker && (
            <div className="absolute inset-x-0 top-0 z-30">
              <PlaylistPicker
                title={picker === 'target' ? 'Wohin sollen deine Funde?' : `„${top?.track.name ?? ''}“ auch in …`}
                onPick={(t) => {
                  const mode = picker;
                  setPicker(null);
                  if (mode === 'target') setTarget(t);
                  else void toggleExtra(t);
                }}
                onClose={() => setPicker(null)}
              />
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

function ClassicsSetup({ sel, onChange, onStart }: { sel: ClassicsSel; onChange: (s: ClassicsSel) => void; onStart: () => void }) {
  const [custom, setCustom] = useState('');
  const library = useStore((s) => s.library);
  const dna = useStore((s) => s.dna);
  // Deine Genres zuerst (die drei stärksten als „Für dich“), dazu Künstler aus deinen Likes.
  const mine = useMemo(() => personalClassics(library, dna), [library, dna]);
  const worlds = useMemo(() => {
    const rank = (id: string) => (mine.worlds.includes(id) ? mine.worlds.indexOf(id) : 99);
    return [...CLASSIC_WORLDS].sort((a, b) => rank(a.id) - rank(b.id));
  }, [mine]);
  const forYou = new Set(mine.worlds.slice(0, 3));
  const world = CLASSIC_WORLDS.find((w) => w.id === sel.world);
  const suggestions = [...new Set([...(world?.artists ?? []), ...sel.artists.filter((a) => !mine.artists.includes(a))])];
  const toggleArtist = (a: string) => onChange({ ...sel, artists: sel.artists.includes(a) ? sel.artists.filter((x) => x !== a) : [...sel.artists, a].slice(0, 8) });
  const addCustom = () => {
    const a = custom.trim();
    if (a && !sel.artists.includes(a)) onChange({ ...sel, artists: [...sel.artists, a].slice(0, 8) });
    setCustom('');
  };
  const chip = (a: string) => (
    <button
      key={a}
      type="button"
      onClick={() => toggleArtist(a)}
      className={cx('h-fit rounded-full px-3 py-1.5 text-[13px] font-semibold transition', sel.artists.includes(a) ? 'bg-accent text-white' : 'bg-[#F2F2F5] hover:bg-line')}
    >
      {a}
    </button>
  );
  const label = 'text-[12px] font-semibold uppercase tracking-wider text-muted';
  return (
    <div className="absolute inset-0 flex flex-col overflow-hidden rounded-[28px] bg-white p-5 shadow-lift">
      <div className="tight-2 text-xl font-bold">Klassiker, die man kennen muss</div>
      <p className="mt-1 text-[13px] leading-snug text-muted">Genre und Künstler wählen. Vibeify sucht die Songs aus den meisten Best-of-Listen – ohne die, die du schon hast.</p>
      <div className="no-scrollbar mt-3 flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto">
        <div>
          <div className={label}>Genre</div>
          <div className="mt-1.5 flex flex-wrap gap-1.5">
            {worlds.map((w) => (
              <button
                key={w.id}
                type="button"
                onClick={() => onChange({ ...sel, world: sel.world === w.id ? undefined : w.id })}
                className={cx('inline-flex items-center gap-1 rounded-full px-3 py-1.5 text-[13px] font-semibold transition', sel.world === w.id ? 'bg-ink text-white' : 'bg-[#F2F2F5] hover:bg-line')}
              >
                {w.label}
                {forYou.has(w.id) && <span className={cx('rounded-full px-1.5 text-[10px] font-bold', sel.world === w.id ? 'bg-white/20' : 'bg-accent-soft text-accent-ink')}>für dich</span>}
              </button>
            ))}
          </div>
        </div>
        {suggestions.length > 0 && (
          <div>
            <div className={label}>{world ? `Künstler · ${world.label}` : 'Künstler'}</div>
            <div className="mt-1.5 flex flex-wrap gap-1.5">{suggestions.map(chip)}</div>
          </div>
        )}
        {mine.artists.length > 0 && (
          <div>
            <div className={label}>Aus deinen Likes – deren Klassiker, die dir noch fehlen</div>
            <div className="mt-1.5 flex flex-wrap gap-1.5">{mine.artists.map(chip)}</div>
          </div>
        )}
      </div>
      <div className="mt-3 flex gap-2">
        <input
          value={custom}
          onChange={(e) => setCustom(e.target.value)}
          onKeyDown={(e) => e.key === 'Enter' && addCustom()}
          placeholder="Weiterer Künstler …"
          className="min-w-0 flex-1 rounded-xl border border-line bg-[#F7F7F9] px-3 py-2 text-[14px] outline-none focus:border-accent"
        />
        <Button variant="dark" disabled={!sel.world && !sel.artists.length} onClick={onStart}>
          Los
        </Button>
      </div>
    </div>
  );
}

/** Eine Karte pro Song (auch über Fassungen hinweg). */
function dedupe(cards: Card[]): Card[] {
  const seen = new Set<string>();
  return cards.filter((c) => {
    const k = songKey(c.track);
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });
}

/** Geschmack aus den bisherigen Funden: deren Künstler als Ausgangspunkt. */
function keptTaste(kept: Track[]) {
  const artists = [...new Set(kept.flatMap((t) => t.artists.slice(0, 1).map((a) => a.name)))];
  return { topArtists: artists.slice(0, 12), genres: [], favorites: kept.slice(0, 25).map((t) => `${t.name} – ${t.artists[0]?.name ?? ''}`) };
}

const exitTo = (v: Verdict) => ({
  x: v === 'nope' ? -520 : v === 'like' ? 520 : 0,
  y: v === 'banger' ? -560 : 0,
  opacity: 0,
  transition: { duration: 0.28 },
});

function SwipeCard({ card, depth, onDecide, custom }: { card: Card; depth: number; onDecide: (v: Verdict) => void; custom: Verdict }) {
  const x = useMotionValue(0);
  const y = useMotionValue(0);
  const rotate = useTransform(x, [-220, 220], [-14, 14]);
  const likeOpacity = useTransform(x, [30, 120], [0, 1]);
  const nopeOpacity = useTransform(x, [-120, -30], [1, 0]);
  const bangerOpacity = useTransform(y, [-120, -30], [1, 0]);
  const isTop = depth === 0;

  const onDragEnd = (_: unknown, info: PanInfo) => {
    if (info.offset.y < -110 && Math.abs(info.offset.x) < 120) onDecide('banger');
    else if (info.offset.x > 110 || info.velocity.x > 600) onDecide('like');
    else if (info.offset.x < -110 || info.velocity.x < -600) onDecide('nope');
  };

  const t = card.track;
  return (
    <motion.div
      className={cx('absolute inset-0 overflow-hidden rounded-[28px] bg-white shadow-lift', isTop ? 'cursor-grab active:cursor-grabbing' : 'pointer-events-none')}
      style={{
        x: isTop ? x : 0,
        y: isTop ? y : 0,
        rotate: isTop ? rotate : 0,
        zIndex: 10 - depth,
      }}
      initial={{ scale: 0.92, opacity: 0, y: 20 }}
      animate={{ scale: 1 - depth * 0.04, opacity: 1, y: depth * 14 }}
      custom={custom}
      variants={{ exit: exitTo }}
      exit="exit"
      drag={isTop}
      dragSnapToOrigin
      dragElastic={0.9}
      onDragEnd={onDragEnd}
    >
      {t.album.imageLarge || t.album.image ? (
        <img src={t.album.imageLarge ?? t.album.image} alt="" draggable={false} className="h-[72%] w-full select-none object-cover" />
      ) : (
        <div className="h-[72%] w-full bg-line" />
      )}
      <div className="flex flex-col gap-1.5 p-5">
        <span className={cx('self-start rounded-full px-2.5 py-1 text-xs font-semibold', KIND_STYLE[card.kind])}>{KIND_LABEL[card.kind]}</span>
        <span className="tight-2 truncate text-2xl font-bold">{t.name}</span>
        <span className="truncate text-[15px] text-muted">
          {t.artists.map((a) => a.name).join(', ')} · {card.why}
        </span>
      </div>
      {isTop && (
        <>
          <motion.span style={{ opacity: likeOpacity }} className="absolute left-5 top-5 rotate-[-10deg] rounded-xl border-[3px] border-[#1FA971] px-3 py-1 text-xl font-extrabold text-[#1FA971]">
            BEHALTEN
          </motion.span>
          <motion.span style={{ opacity: nopeOpacity }} className="absolute right-5 top-5 rotate-[10deg] rounded-xl border-[3px] border-muted-2 px-3 py-1 text-xl font-extrabold text-muted-2">
            WEG
          </motion.span>
          <motion.span style={{ opacity: bangerOpacity }} className="absolute inset-x-0 top-[30%] mx-auto w-max rounded-xl border-[3px] border-loop px-3 py-1 text-xl font-extrabold text-loop">
            BANGER
          </motion.span>
        </>
      )}
    </motion.div>
  );
}

function RoundButton({
  label,
  hint,
  onClick,
  disabled,
  small,
  className,
  children,
}: {
  label: string;
  hint?: string;
  onClick: () => void;
  disabled?: boolean;
  small?: boolean;
  className?: string;
  children: React.ReactNode;
}) {
  return (
    <span className="flex flex-col items-center gap-1.5">
      <button
        type="button"
        aria-label={label}
        title={label}
        onClick={onClick}
        disabled={disabled}
        className={cx('grid place-items-center rounded-full bg-white shadow-lift transition active:scale-90 disabled:opacity-40', small ? 'size-12' : 'size-16', className)}
      >
        {children}
      </button>
      {hint && <kbd className="hidden rounded-md bg-line px-1.5 py-0.5 font-sans text-[11px] font-semibold text-muted [@media(hover:hover)]:block">{hint}</kbd>}
    </span>
  );
}

function EmptyCard({ title, text, action, actionLabel }: { title: string; text: string; action: () => void; actionLabel: string }) {
  return (
    <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 rounded-[28px] bg-white p-8 text-center shadow-card">
      <span className="tight-2 text-2xl font-bold">{title}</span>
      <span className="text-muted">{text}</span>
      <Button variant="dark" className="mt-3" onClick={action}>
        {actionLabel}
      </Button>
    </div>
  );
}
