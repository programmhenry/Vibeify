import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ChevronLeft, Play, Shuffle } from 'lucide-react';
import { PRESETS, presetById, presetForPlaylistName } from '../engine/presets';
import { buildMix } from '../engine/mix';
import type { Intent, PickedTrack } from '../engine/types';
import { play } from '../lib/spotify';
import { href, useRoute } from '../lib/router';
import { MIX_STAGES, customIntent, engineInput, generateMix, saveMix, toast, useStore, type MixResult } from '../lib/store';
import { tracker, type ProgressInfo } from '../lib/progress';
import { TrackRow } from '../components/TrackRow';
import { PreviewBar } from '../components/PreviewBar';
import { Button, Card, Cover, LoadingProgress, Segmented, Toggle, cx, duration } from '../components/ui';

const cache = new Map<string, MixResult>();

// Gewünschte Länge für Vorlagen merken (z. B. immer 80 Songs).
const LENGTH_KEY = 'vibeify.mixLength';
const savedLength = (): number | undefined => {
  const n = Number(localStorage.getItem(LENGTH_KEY));
  return n >= 10 && n <= 150 ? n : undefined;
};
const lengthLabel = (n: number) => `${n} Songs · ca. ${n * 3.4 >= 90 ? `${(n * 3.4 / 60).toFixed(1).replace('.', ',')} Std.` : `${Math.round(n * 3.4)} Min.`}`;

export function MixList() {
  const saved = useStore((s) => s.saved);
  return (
    <div className="mx-auto max-w-[1160px] px-5 pt-8 md:px-10 md:pt-14">
      <h1 className="tight text-[40px] font-extrabold leading-none md:text-[64px]">Mixe.</h1>
      <p className="mt-3 max-w-xl text-[17px] font-medium text-muted md:text-[19px]">Jeder Klick mischt neu – passend zum Moment, mit wenig Dauerschleife.</p>
      <div className="mt-8 grid grid-cols-2 gap-5 sm:grid-cols-3 lg:grid-cols-4">
        {PRESETS.map((m) => (
          <a key={m.id} href={href(`/mix/${m.id}`)} className="flex flex-col gap-2">
            <Cover title={m.cover} palette={m.palette} />
            <span className="pt-1 text-[15px] font-semibold">{m.title}</span>
            <span className="text-[13px] leading-snug text-muted">{m.blurb}</span>
          </a>
        ))}
      </div>
      {saved.length > 0 && (
        <section className="mt-14">
          <h2 className="tight-2 mb-4 text-[22px] font-bold md:text-[30px]">Von Vibeify gespeichert</h2>
          <div className="grid grid-cols-3 gap-4 sm:grid-cols-4 lg:grid-cols-6">
            {saved.map((s) => (
              <a key={s.playlistId} href={s.url ?? `https://open.spotify.com/playlist/${s.playlistId}`} target="_blank" rel="noreferrer" className="flex flex-col gap-2">
                <Cover title={s.cover} palette={s.palette} size="sm" />
                <span className="truncate text-[13px] font-semibold">{s.name}</span>
              </a>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}

export function MixScreen({ id }: { id: string }) {
  const route = useRoute();
  const q = route.query.get('q') ?? '';
  const key = id === 'custom' ? `custom:${q}` : id;
  const preset = presetById(id);
  const playlists = useStore((s) => s.playlists);
  const me = useStore((s) => s.me);
  const dnaCount = useStore((s) => Object.keys(s.dna).length);
  const [mix, setMix] = useState<MixResult | null>(cache.get(key) ?? null);
  const [busy, setBusy] = useState<string | null>(mix ? null : 'load');
  const [error, setError] = useState<string | null>(null);
  const [avoidRecent, setAvoidRecent] = useState(true);
  const [refine, setRefine] = useState('');
  const [progress, setProgress] = useState<ProgressInfo | null>(null);

  const target = useMemo(
    () => (preset ? playlists.find((p) => p.ownerId === me?.id && presetForPlaylistName(p.name)?.id === preset.id && !/vibeify/i.test(p.name)) : undefined),
    [preset, playlists, me],
  );

  const update = useCallback(
    (m: MixResult) => {
      cache.set(key, m);
      setMix(m);
    },
    [key],
  );

  const run = useCallback(
    async (intent?: Intent, exclude?: Set<string>, label = 'load') => {
      setBusy(label);
      setError(null);
      setProgress(null);
      const steps = tracker('mix', MIX_STAGES, setProgress);
      try {
        let i = intent;
        if (!i && id === 'custom') {
          steps.step('intent');
          i = await customIntent(q);
        }
        const m = await generateMix({ presetId: preset?.id, intent: i, exclude, ignoreHistory: !avoidRecent, length: i ? undefined : savedLength(), steps });
        steps.done();
        update(m);
      } catch (e) {
        steps.stop();
        setError((e as Error).message);
      } finally {
        setBusy(null);
      }
    },
    [id, q, preset, update, avoidRecent],
  );

  useEffect(() => {
    if (!cache.get(key)) void run();
    else setMix(cache.get(key)!);
  }, [key]); // eslint-disable-line react-hooks/exhaustive-deps

  // Regler ändern -> neu mischen (kurz entprellt)
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const tweak = (patch: Partial<Intent>) => {
    if (!mix) return;
    const intent = { ...mix.intent, ...patch };
    update({ ...mix, intent });
    clearTimeout(timer.current);
    timer.current = setTimeout(() => run(intent, undefined, 'tweak'), 350);
  };

  const reshuffle = () => {
    if (!mix) return;
    void run(mix.intent, new Set(mix.picks.map((p) => p.track.id)), 'shuffle');
  };

  const swap = (index: number) => {
    if (!mix) return;
    const current = new Set(mix.picks.map((p) => p.track.id));
    const [next] = buildMix(engineInput(), { ...mix.intent, length: 1, discoveryShare: 0, loopShare: 0 }, undefined, current);
    if (!next) return;
    const picks = [...mix.picks];
    picks[index] = next;
    update({ ...mix, picks });
  };

  const remove = (index: number) => {
    if (!mix) return;
    update({ ...mix, picks: mix.picks.filter((_, i) => i !== index) });
  };

  const save = async (replace: boolean) => {
    if (!mix) return;
    if (replace && target && !window.confirm(`„${target.name}“ durch diese ${mix.picks.length} Songs ersetzen? Die ursprüngliche Version wird gesichert und lässt sich unter „Playlists“ wiederherstellen.`)) return;
    setBusy(replace ? 'replace' : 'save');
    try {
      const saved = await saveMix(replace && target ? { ...mix, targetPlaylist: { id: target.id, name: target.name } } : mix);
      toast(replace ? `„${target?.name}“ ist aufgefrischt. Die alte Version ist gesichert.` : `„${saved.name}“ ist jetzt in deinem Spotify.`, { href: saved.url });
    } catch (e) {
      toast((e as Error).message, { tone: 'error' });
    } finally {
      setBusy(null);
    }
  };

  const playAll = async () => {
    if (!mix) return;
    const ok = await play({ uris: mix.picks.map((p) => p.track.uri) }).catch(() => false);
    if (!ok) toast('Öffne Spotify auf einem Gerät (Handy oder Mac), dann spielt Vibeify dort ab.');
  };

  const counts = useMemo(() => {
    const c = { forgotten: 0, rotation: 0, loop: 0, discovery: 0 };
    for (const p of mix?.picks ?? []) c[p.source === 'discovery' ? 'discovery' : p.status]++;
    return c;
  }, [mix]);
  const totalMs = mix?.picks.reduce((s, p) => s + p.track.durationMs, 0) ?? 0;

  if (!mix)
    return (
      <div className="mx-auto max-w-[1160px] px-5 pt-10 md:px-10">
        <BackLink />
        {error ? (
          <Card className="mt-6 p-8">
            <p className="font-semibold">Das hat nicht geklappt.</p>
            <p className="mt-1 text-muted">{error}</p>
            <Button className="mt-5" variant="dark" onClick={() => run()}>
              Nochmal
            </Button>
          </Card>
        ) : (
          <MixSkeleton progress={progress} label={id === 'custom' ? `KI versteht „${q}“ …` : 'Mische …'} />
        )}
      </div>
    );

  const intent = mix.intent;
  const energyMid = Math.round((intent.energy[0] + intent.energy[1]) / 2);

  return (
    <div className="mx-auto flex max-w-[1160px] flex-wrap items-start gap-8 px-5 pt-6 md:px-10 md:pt-12">
      <header className="flex w-full flex-col gap-6 sm:flex-row sm:items-end md:gap-9">
        <div className="flex items-start justify-between sm:block">
          <BackLink className="sm:hidden" />
        </div>
        <div className="flex items-end gap-4 sm:contents">
          <Cover title={mix.cover} palette={mix.palette} size="lg" className="w-[132px] shrink-0 shadow-[0_24px_48px_rgba(0,0,0,0.25)] sm:w-[232px]" />
          <div className="flex min-w-0 flex-1 flex-col gap-2.5">
            <BackLink className="hidden sm:inline-flex" />
            <span className="text-[11px] font-semibold uppercase tracking-wider text-muted md:text-[13px]">
              Mix{target ? ` · kann deine Playlist „${target.name}“ auffrischen` : ''} · {mix.picks.length} Songs · {duration(totalMs)}
            </span>
            <h1 className="tight text-[28px] font-extrabold leading-none md:text-[56px]">{intent.name}</h1>
            <p className="max-w-[600px] text-[13px] leading-snug text-muted md:text-[17px]">{intent.description}</p>
          </div>
        </div>
      </header>
      <div className="-mt-2 flex w-full flex-wrap gap-2.5">
        <Button variant="accent" icon={<Play className="size-3.5" fill="currentColor" />} onClick={playAll}>
          Abspielen
        </Button>
        {target && (
          <Button busy={busy === 'replace'} onClick={() => save(true)}>
            „{target.name}“ auffrischen
          </Button>
        )}
        <Button busy={busy === 'save'} onClick={() => save(false)}>
          Als Playlist speichern
        </Button>
        <Button busy={busy === 'shuffle'} icon={<Shuffle className="size-4" />} onClick={reshuffle}>
          Neu mischen
        </Button>
      </div>

      <section aria-label="Songliste" className={cx('min-w-0 flex-[999_1_540px] rounded-3xl bg-white p-2 shadow-card md:p-3', busy === 'tweak' && 'opacity-60 transition')}>
        {busy && busy !== 'save' && busy !== 'replace' && progress && progress.pct < 1 && progress.etaSec !== 0 && (
          <LoadingProgress p={progress} className="px-3 pb-2 pt-3" />
        )}
        <div className="flex flex-wrap gap-x-4 gap-y-1 border-b border-line px-3 pb-3.5 pt-2.5 text-[13px] text-muted-2">
          <Legend color="bg-accent" label={`Vergessen ${counts.forgotten}`} />
          <Legend color="bg-faint" label={`Rotation ${counts.rotation}`} />
          <Legend color="bg-loop" label={`Dauerschleife ${counts.loop}`} />
          {counts.discovery > 0 && <Legend color="bg-[#1FA971]" label={`Neu ${counts.discovery}`} />}
        </div>
        {dnaCount < 50 && (
          <p className="mx-3 mt-3 rounded-xl bg-accent-soft px-3 py-2 text-[13px] text-accent-ink">
            Gemini analysiert gerade deine Songs. Bis die Song-DNA fertig ist, sind die Mixe noch grob.
          </p>
        )}
        {mix.picks.length > 0 && (
          <div className="px-1 pt-3 md:px-2">
            <PreviewBar
              picks={mix.picks}
              onRemove={(p) => {
                const i = mix.picks.findIndex((x) => x.track.id === p.track.id);
                if (i >= 0) remove(i);
              }}
              groups={[
                ...(counts.discovery > 0 ? [{ label: 'Neue vorhören', filter: (p: PickedTrack) => p.source === 'discovery' }] : []),
                { label: counts.discovery > 0 ? 'Alle' : 'Durchhören' },
              ]}
              hint="Song für Song ab der besten Stelle reinhören: passt oder raus. Gespeichert wird erst, wenn du willst."
            />
          </div>
        )}
        {mix.picks.map((p, i) => (
          <TrackRow key={p.track.id + i} pick={p} index={i} onSwap={p.source === 'library' ? () => swap(i) : undefined} onRemove={() => remove(i)} />
        ))}
        {!mix.picks.length && <p className="p-6 text-muted">Keine passenden Songs gefunden. Lockere den Feinschliff oder beschreibe den Mix anders.</p>}
      </section>

      <aside aria-label="Mix einstellen" className="flex w-full flex-col gap-4 lg:max-w-[340px] lg:flex-[1_1_300px]">
        <Card className="flex flex-col gap-6 p-6">
          <h2 className="tight-2 text-xl font-bold">Feinschliff</h2>
          <Slider
            id="length"
            label="Länge"
            valueLabel={lengthLabel(intent.length)}
            valueClass="text-accent"
            min={10}
            max={150}
            step={5}
            value={intent.length}
            onChange={(v) => {
              if (preset) localStorage.setItem(LENGTH_KEY, String(v));
              tweak({ length: v });
            }}
            hint={preset ? 'Wird für alle Vorlagen gemerkt' : undefined}
          />
          <Slider
            id="loop"
            label="Dauerschleife-Anteil"
            valueLabel={`${Math.round(intent.loopShare * 100)} %`}
            valueClass="text-loop-ink"
            value={intent.loopShare * 100}
            onChange={(v) => tweak({ loopShare: v / 100 })}
            hint="Weniger heißt: mehr Vergessenes"
          />
          <Slider
            id="energy"
            label="Energie"
            valueLabel={['Ganz ruhig', 'Ruhig', 'Mittel', 'Hoch', 'Maximal'][energyMid - 1]}
            valueClass="text-accent"
            min={1}
            max={5}
            step={1}
            value={energyMid}
            onChange={(v) => tweak({ energy: v <= 2 ? [1, v + 1] : v >= 4 ? [v - 1, 5] : [2, 4] })}
          />
          <div className="flex flex-col gap-2">
            <span className="text-sm font-semibold">Quelle</span>
            <Segmented
              value={intent.discoveryShare > 0 ? 'mix' : 'likes'}
              options={[
                { value: 'likes', label: 'Meine Likes' },
                { value: 'mix', label: '+ Entdecken' },
              ]}
              onChange={(v) => tweak({ discoveryShare: v === 'mix' ? 0.35 : 0 })}
            />
          </div>
          <Toggle label="Gerade Vorgeschlagenes meiden" checked={avoidRecent} onChange={setAvoidRecent} />
        </Card>
        <Card className="flex flex-col gap-3 p-6">
          <h2 className="tight-2 text-xl font-bold">Noch was ändern?</h2>
          <label htmlFor="refine" className="sr-only">
            Mix anpassen
          </label>
          <textarea
            id="refine"
            rows={3}
            value={refine}
            onChange={(e) => setRefine(e.target.value)}
            placeholder="Weniger Phonk, mehr 2016er Trap"
            className="resize-none rounded-2xl bg-canvas p-3.5 text-[15px] outline-none focus:ring-2 focus:ring-accent/30"
          />
          <Button
            variant="dark"
            className="rounded-[14px]"
            busy={busy === 'refine'}
            disabled={!refine.trim()}
            onClick={async () => {
              setBusy('refine');
              try {
                const intentNext = await customIntent(refine, intent);
                setRefine('');
                await run(intentNext, undefined, 'refine');
              } catch (e) {
                toast((e as Error).message, { tone: 'error' });
                setBusy(null);
              }
            }}
          >
            Anpassen
          </Button>
        </Card>
        <p className="mx-2 text-[13px] leading-relaxed text-muted">
          Tipp auf die Flamme, um einen Song als Banger zu markieren. Markierte Songs kommen in Gym-, Party- und Banger-Mixe öfter dran.
        </p>
      </aside>
    </div>
  );
}

function Slider(props: { id: string; label: string; valueLabel: string; valueClass: string; value: number; onChange: (v: number) => void; hint?: string; min?: number; max?: number; step?: number }) {
  return (
    <div className="flex flex-col gap-2">
      <label htmlFor={props.id} className="flex justify-between text-sm font-semibold">
        <span>{props.label}</span>
        <span className={props.valueClass}>{props.valueLabel}</span>
      </label>
      <input
        id={props.id}
        type="range"
        min={props.min ?? 0}
        max={props.max ?? 100}
        step={props.step ?? 5}
        value={props.value}
        onChange={(e) => props.onChange(Number(e.target.value))}
      />
      {props.hint && <span className="text-xs text-muted">{props.hint}</span>}
    </div>
  );
}

function Legend({ color, label }: { color: string; label: string }) {
  return (
    <span className="flex items-center gap-1.5">
      <span className={cx('size-2 rounded-full', color)} />
      {label}
    </span>
  );
}

function BackLink({ className }: { className?: string }) {
  return (
    <a href={href('/mixe')} className={cx('inline-flex min-h-11 items-center gap-1 text-base font-medium text-accent', className)}>
      <ChevronLeft className="size-5" />
      Mixe
    </a>
  );
}

function MixSkeleton({ label, progress }: { label: string; progress: ProgressInfo | null }) {
  return (
    <div className="mt-6 flex flex-col gap-6">
      <div className="flex items-end gap-6">
        <div className="skeleton aspect-square w-[132px] rounded-2xl md:w-[232px]" />
        <div className="flex w-full max-w-[360px] flex-col gap-3">
          <LoadingProgress p={progress} fallback={label} />
          <div className="skeleton h-10 w-64 max-w-full rounded-xl" />
        </div>
      </div>
      <Card className="flex flex-col gap-3 p-4">
        {Array.from({ length: 8 }, (_, i) => (
          <div key={i} className="flex items-center gap-3">
            <div className="skeleton size-11 rounded-lg" />
            <div className="skeleton h-4 flex-1 rounded" />
          </div>
        ))}
      </Card>
    </div>
  );
}
