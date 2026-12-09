import { useEffect, useMemo, useRef, useState } from 'react';
import { ChevronDown, ChevronLeft, ImagePlus, Shuffle } from 'lucide-react';
import { CoverStudio } from '../components/CoverStudio';
import type { PickedTrack } from '../engine/types';
import { TrackRow } from '../components/TrackRow';
import { PreviewBar } from '../components/PreviewBar';
import { Art, Button, Card, Cover, LoadingProgress, Progress, SectionTitle, Segmented, fmt } from '../components/ui';
import type { ProgressInfo } from '../lib/progress';
import type { RefreshPlan } from '../engine/auto';
import { presetForPlaylistName } from '../engine/presets';
import { href } from '../lib/router';
import type { PlaylistInfo } from '../lib/spotify';
import {
  applyExtend,
  applyRefresh,
  byLastPlayed,
  lastPlayedText,
  getState,
  loadPlaylists,
  paletteFor,
  planExtend,
  planRefresh,
  playlistHealth,
  rejectExtend,
  toast,
  undoExtend,
  undoRefresh,
  useStore,
  type ExtendPlan,
  type PlaylistHealth,
} from '../lib/store';

const PAGE = 'mx-auto max-w-[1160px] px-5 pt-8 md:px-10 md:pt-14';
const LIST_CHECK_LIMIT = 12;
const TRACK_TOUCH_TARGETS = 'max-md:[&_button]:min-h-11 max-md:[&_button]:min-w-11';

let catalogRequest: Promise<boolean> | undefined;

function requestCatalog() {
  catalogRequest ??= loadPlaylists().finally(() => {
    catalogRequest = undefined;
  });
  return catalogRequest;
}

function usePlaylistCatalog() {
  const playlists = useStore((s) => s.playlists);
  const [loading, setLoading] = useState(!playlists.length);

  useEffect(() => {
    if (getState().playlists.length) {
      setLoading(false);
      return;
    }
    let active = true;
    void requestCatalog()
      .then((ok) => {
        if (!ok && active) toast('Deine Playlists konnten nicht geladen werden.', { tone: 'error' });
      })
      .catch((error: unknown) => {
        if (active) toast(error instanceof Error ? error.message : 'Deine Playlists konnten nicht geladen werden.', { tone: 'error' });
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  return { playlists, loading: loading && !playlists.length };
}

function useLoopShares(playlists: PlaylistInfo[]) {
  const [shares, setShares] = useState<Record<string, number | null>>({});
  const queue = useRef(Promise.resolve());

  useEffect(() => {
    let active = true;
    queue.current = queue.current.then(async () => {
      if (!active) return;
      setShares({});
      for (const playlist of playlists.slice(0, LIST_CHECK_LIMIT)) {
        if (!active) break;
        const share = await playlistHealth(playlist).then((health) => health.loopShare, () => null);
        if (active) setShares((current) => ({ ...current, [playlist.id]: share }));
      }
    });
    return () => {
      active = false;
    };
  }, [playlists]);

  return shares;
}

function playlistCover(playlist: PlaylistInfo, large = false) {
  const size = large ? 'w-[132px] sm:w-[232px]' : 'w-14 sm:w-16';
  return playlist.image ? (
    <Art src={playlist.image} className={`aspect-square ${size} ${large ? 'rounded-2xl shadow-art' : 'rounded-xl'}`} />
  ) : (
    <Cover title={playlist.name} palette={paletteFor(playlist.name)} size={large ? 'md' : 'sm'} className={`${size} shrink-0`} />
  );
}

function LoopShare({ share }: { share: number | null | undefined }) {
  if (share === undefined) {
    return (
      <div role="status" className="mt-1.5 space-y-1.5">
        <span className="sr-only">Dauerschleife wird geprüft</span>
        <div className="skeleton h-3 w-24 rounded" aria-hidden="true" />
        <div className="skeleton h-1.5 rounded-full" aria-hidden="true" />
      </div>
    );
  }
  if (share === null) return <p className="mt-1.5 text-xs text-muted">Check gerade nicht verfügbar</p>;
  return (
    <div className="mt-1.5 space-y-1.5">
      <p className="text-xs font-semibold text-loop-ink">{Math.round(share * 100)} % Dauerschleife</p>
      <Progress value={share} color="var(--color-loop)" className="max-w-60" />
    </div>
  );
}

function CatalogSkeleton() {
  return (
    <div role="status">
      <span className="sr-only">Playlists werden geladen</span>
      <Card className="divide-y divide-line px-4 md:px-6">
        {[0, 1, 2].map((row) => (
          <div key={row} aria-hidden="true" className="flex items-center gap-3 py-4">
            <div className="skeleton size-14 shrink-0 rounded-xl" />
            <div className="min-w-0 flex-1 space-y-2">
              <div className="skeleton h-4 w-2/3 max-w-48 rounded" />
              <div className="skeleton h-3 w-1/3 max-w-28 rounded" />
            </div>
            <div className="skeleton h-11 w-24 shrink-0 rounded-full" />
          </div>
        ))}
      </Card>
    </div>
  );
}

export function Playlists() {
  const { playlists, loading } = usePlaylistCatalog();
  const meId = useStore((s) => s.me?.id);
  const plays = useStore((s) => s.playlistPlays);
  // Zuletzt gehörte Playlists zuerst.
  const own = useMemo(() => byLastPlayed(playlists.filter((playlist) => playlist.ownerId === meId), plays), [playlists, meId, plays]);
  const followed = playlists.filter((playlist) => playlist.ownerId !== meId);
  const shares = useLoopShares(own);

  return (
    <div className={PAGE}>
      <header>
        <h1 className="tight text-[40px] font-extrabold leading-none md:text-[64px]">Playlists.</h1>
        <p className="mt-3 text-[17px] font-medium text-muted md:text-[19px]">Zuletzt gehörte zuerst. Erweitern im selben Vibe oder totgehörte Songs austauschen.</p>
      </header>

      <section className="mt-8" aria-label="Deine Playlists">
        {loading ? <CatalogSkeleton /> : own.length ? (
          <Card className="px-4 md:px-6">
            <ul className="divide-y divide-line">
              {own.map((playlist, index) => (
                <li key={playlist.id} className="grid grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-3 py-4 sm:gap-4">
                  {playlistCover(playlist)}
                  <div className="min-w-0">
                    <p className="break-words text-[15px] font-semibold leading-tight md:text-lg">{playlist.name}</p>
                    <p className="mt-0.5 text-[13px] text-muted">
                      {fmt(playlist.total)} Songs{plays[playlist.id] ? ` · ${lastPlayedText(plays[playlist.id])}` : ''}
                    </p>
                    {index < LIST_CHECK_LIMIT && <LoopShare share={shares[playlist.id]} />}
                  </div>
                  <a
                    href={href(`/playlist/${playlist.id}`)}
                    aria-label={`„${playlist.name}“ öffnen`}
                    className="inline-flex min-h-11 items-center justify-center rounded-full bg-line px-3 text-[13px] font-semibold text-accent transition hover:bg-accent-soft sm:px-5 sm:text-[15px]"
                  >
                    {presetForPlaylistName(playlist.name) ? 'Auffrischen' : 'Erweitern'}
                  </a>
                </li>
              ))}
            </ul>
          </Card>
        ) : (
          <Card className="p-5 text-muted md:p-6">Du hast hier noch keine eigenen Playlists.</Card>
        )}
      </section>

      {followed.length > 0 && (
        <Card className="mt-6 px-4 md:px-6">
          <details className="group">
            <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-3 py-2 text-sm font-semibold text-muted-2 [&::-webkit-details-marker]:hidden">
              Gefolgt
              <ChevronDown aria-hidden="true" className="size-4 shrink-0 transition group-open:rotate-180" />
            </summary>
            <ul className="divide-y divide-line border-t border-line pb-2 text-sm text-muted">
              {followed.map((playlist) => <li key={playlist.id} className="break-words py-2.5">{playlist.name}</li>)}
            </ul>
          </details>
        </Card>
      )}
    </div>
  );
}

function BackLink() {
  return (
    <a href={href('/playlists')} className="inline-flex min-h-11 self-start items-center gap-1 text-base font-medium text-accent">
      <ChevronLeft aria-hidden="true" className="size-5" />
      Playlists
    </a>
  );
}

export function PlaylistDetail({ id }: { id: string }) {
  const { playlists, loading } = usePlaylistCatalog();
  const meId = useStore((s) => s.me?.id);
  const playlist = playlists.find((p) => p.id === id && p.ownerId === meId);

  if (playlist) return <PlaylistPreview key={id} playlist={playlist} />;

  return (
    <div className={PAGE}>
      <BackLink />
      <div className="mt-6">
        {loading ? <CatalogSkeleton /> : <Card className="p-5 text-muted md:p-6">Diese Playlist ist hier nicht verfügbar.</Card>}
      </div>
    </div>
  );
}

type Mode = 'extend' | 'refresh';

function PlaylistPreview({ playlist }: { playlist: PlaylistInfo }) {
  const id = playlist.id;
  const [health, setHealth] = useState<PlaylistHealth | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [revision, setRevision] = useState(0);
  // Gym/Running & Co. werden aufgefrischt, alles andere (z. B. sentimentale Playlists) erweitert.
  const [mode, setMode] = useState<Mode>(presetForPlaylistName(playlist.name) ? 'refresh' : 'extend');
  const [studio, setStudio] = useState(false);

  useEffect(() => {
    let active = true;
    const info = getState().playlists.find((p) => p.id === id);
    if (!info) return;
    playlistHealth(info).then(
      (h) => active && setHealth(h),
      (e: unknown) => active && setError(e instanceof Error ? e.message : 'Die Playlist konnte nicht geladen werden.'),
    );
    return () => {
      active = false;
    };
  }, [id, revision]);

  const reload = () => {
    setHealth(null);
    setError(null);
    setRevision((r) => r + 1);
  };

  return (
    <div className={PAGE}>
      <header className="flex flex-col gap-3 sm:flex-row sm:items-end sm:gap-7 md:gap-9">
        <div className="sm:hidden"><BackLink /></div>
        <div className="flex items-end gap-4 sm:contents">
          {playlistCover(playlist, true)}
          <div className="flex min-w-0 flex-1 flex-col gap-2">
            <div className="hidden sm:block"><BackLink /></div>
            <h1 className="tight break-words text-[28px] font-extrabold leading-none md:text-[56px]">{playlist.name}</h1>
            {health && (
              <p className="text-sm font-semibold text-muted md:text-base">
                {fmt(health.tracks.length)} Songs · <span className="text-loop-ink">{Math.round(health.loopShare * 100)} % Dauerschleife</span>
              </p>
            )}
            <button
              type="button"
              onClick={() => setStudio((v) => !v)}
              aria-expanded={studio}
              className="mt-1 inline-flex w-fit items-center gap-1.5 rounded-full bg-white px-3.5 py-2 text-[13px] font-semibold shadow-card transition hover:text-accent"
            >
              <ImagePlus className="size-4" /> {studio ? 'Cover-Studio schließen' : 'Cover gestalten'}
            </button>
          </div>
        </div>
      </header>
      {studio && (
        <div className="mt-6">
          <CoverStudio
            playlistId={playlist.id}
            name={playlist.name}
            onDone={() => {
              setStudio(false);
              void loadPlaylists();
            }}
          />
        </div>
      )}

      <Segmented
        className="mt-6 max-w-[360px]"
        value={mode}
        onChange={setMode}
        options={[
          { value: 'extend', label: 'Erweitern' },
          { value: 'refresh', label: 'Auffrischen' },
        ]}
      />
      <p className="mt-2.5 max-w-2xl text-sm leading-relaxed text-muted">
        {mode === 'extend'
          ? 'Mehr vom selben Gefühl: Vibeify liest Stimmung, Energie und Künstler der Playlist und hängt passende Songs hinten an. Nichts wird entfernt.'
          : 'Banger (Flamme) und Vergessenes bleiben, totgehörte Songs werden ersetzt. Die Originalversion wird gesichert.'}
      </p>

      {error ? (
        <Card className="mt-6 p-5 md:p-6">
          <p role="alert" className="text-muted">{error}</p>
          <Button variant="soft" className="mt-3" onClick={reload}>Erneut versuchen</Button>
        </Card>
      ) : !health ? (
        <div className="mt-6"><CatalogSkeleton /></div>
      ) : mode === 'extend' ? (
        <ExtendPanel key={`e${revision}`} health={health} onDone={reload} />
      ) : (
        <RefreshPanel key={`r${revision}`} health={health} onDone={reload} />
      )}
    </div>
  );
}

const MOOD_DE: Record<string, string> = {
  aggressive: 'aggressiv', hype: 'hype', happy: 'fröhlich', confident: 'selbstbewusst', chill: 'chillig',
  melancholic: 'melancholisch', dark: 'düster', romantic: 'romantisch', dreamy: 'verträumt',
};

function ExtendPanel({ health, onDone }: { health: PlaylistHealth; onDone: () => void }) {
  const id = health.playlist.id;
  const ext = useStore((s) => s.auto.extensions?.[id]);
  const [count, setCount] = useState<'10' | '20' | '30' | '50'>('20');
  const [plan, setPlan] = useState<ExtendPlan | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<'apply' | 'undo' | null>(null);
  const [round, setRound] = useState(0);
  const [progress, setProgress] = useState<ProgressInfo | null>(null);
  const [removed, setRemoved] = useState(0);
  const shown = useRef(new Set<string>());

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError(null);
    setProgress(null);
    // „Andere Vorschläge“: bereits Gezeigtes nicht nochmal.
    const exclude = round > 0 ? new Set(shown.current) : undefined;
    planExtend(health, Number(count), { exclude, onProgress: (p) => active && setProgress(p) }).then(
      (p) => {
        if (!active) return;
        for (const pick of p.add) shown.current.add(pick.track.id);
        setPlan(p);
        setRemoved(0);
        setLoading(false);
      },
      (e: unknown) => active && (setError(e instanceof Error ? e.message : 'Keine Vorschläge gefunden.'), setLoading(false)),
    );
    return () => {
      active = false;
    };
  }, [health, count, round]);

  const apply = async () => {
    if (!plan?.add.length) return;
    if (!window.confirm(`${plan.add.length} Songs an „${health.playlist.name}“ anhängen?`)) return;
    setBusy('apply');
    try {
      await applyExtend(health, plan.add);
      onDone();
    } catch (e) {
      toast(e instanceof Error ? e.message : 'Das hat nicht geklappt.', { tone: 'error' });
    } finally {
      setBusy(null);
    }
  };

  const undo = async () => {
    if (!ext || !window.confirm(`Die letzte Erweiterung (${ext.added} Songs) zurücknehmen? „${health.playlist.name}“ wird auf den Stand davor gesetzt.`)) return;
    setBusy('undo');
    try {
      await undoExtend(id);
      onDone();
    } catch (e) {
      toast(e instanceof Error ? e.message : 'Das hat nicht geklappt.', { tone: 'error' });
    } finally {
      setBusy(null);
    }
  };

  const removePick = (pick: PickedTrack) => {
    setPlan((p) => p && { ...p, add: p.add.filter((x) => x.track.id !== pick.track.id) });
    setRemoved((n) => n + 1);
    void rejectExtend(id, pick.track);
  };

  const vibe = plan?.intent;
  const fromLikes = plan?.add.filter((p) => p.source === 'library').length ?? 0;
  return (
    <>
      <div className="mt-5 flex flex-wrap items-center gap-2.5">
        <Button variant="accent" busy={busy === 'apply'} disabled={busy !== null || loading || !plan?.add.length} onClick={() => void apply()}>
          {plan?.add.length ? `${plan.add.length} Songs hinzufügen` : 'Hinzufügen'}
        </Button>
        <Button variant="white" disabled={busy !== null || loading} icon={<Shuffle aria-hidden="true" className="size-4" />} onClick={() => setRound((r) => r + 1)}>
          Andere Vorschläge
        </Button>
        <Segmented
          className="w-[224px]"
          value={count}
          onChange={setCount}
          options={[
            { value: '10', label: '+10' },
            { value: '20', label: '+20' },
            { value: '30', label: '+30' },
            { value: '50', label: '+50' },
          ]}
        />
        {ext && (
          <Button variant="ghost" busy={busy === 'undo'} disabled={busy !== null} onClick={() => void undo()}>
            Letzte Erweiterung zurücknehmen
          </Button>
        )}
      </div>

      {vibe && (
        <div className="mt-5 flex flex-wrap gap-2 text-[13px] font-semibold">
          {vibe.moods.map((m) => <span key={m} className="rounded-full bg-accent-soft px-3 py-1 text-accent-ink">{MOOD_DE[m] ?? m}</span>)}
          {vibe.genres.map((g) => <span key={g} className="rounded-full bg-line px-3 py-1 capitalize text-muted-2">{g}</span>)}
          <span className="rounded-full bg-line px-3 py-1 text-muted-2">Energie {Math.round(vibe.energy[0])}–{Math.round(vibe.energy[1])}/5</span>
        </div>
      )}

      <div className="mt-5">
        {loading ? (
          <div>
            <LoadingProgress p={progress} fallback="Playlist anhören …" className="mb-4 max-w-[520px]" />
            <CatalogSkeleton />
          </div>
        ) : error ? (
          <Card className="p-5 md:p-6"><p role="alert" className="text-muted">{error}</p></Card>
        ) : plan?.add.length ? (
          <Card className={`min-w-0 p-3 md:p-4 ${TRACK_TOUCH_TARGETS}`}>
            <div className="flex items-baseline justify-between gap-3 px-2 pt-1">
              <SectionTitle>Neu dazu</SectionTitle>
              <span className="text-[13px] text-muted">{fromLikes} aus deinen Likes · {plan.add.length - fromLikes} neu entdeckt</span>
            </div>
            <p className="px-2 pb-2 pt-1 text-[13px] leading-snug text-muted">
              {plan.checked
                ? `Die KI hat ${plan.candidates} Kandidaten gegen die Playlist geprüft${plan.vibe ? ` (${plan.vibe})` : ''}. ${plan.add.length < Number(count) ? `Nur ${plan.add.length} passen wirklich – lieber weniger als falsche.` : ''}`
                : 'Ohne KI-Prüfung (KI gerade nicht erreichbar) – bitte genauer hinschauen.'}{' '}
              {removed > 0
                ? `${removed} aussortiert – Vibeify merkt sich das für „${health.playlist.name}“.`
                : 'Was nicht passt, mit × aussortieren: Vibeify lernt daraus für diese Playlist.'}
            </p>
            {!busy && (
              <div className="px-1 pb-3 pt-1">
                <PreviewBar
                  picks={plan.add}
                  onRemove={removePick}
                  groups={[{ label: 'Alle vorhören' }, ...(fromLikes > 0 && fromLikes < plan.add.length ? [{ label: 'Nur neue', filter: (p: PickedTrack) => p.source === 'discovery' }] : [])]}
                  hint="Jeder Song läuft ab der besten Stelle. Du entscheidest: passt oder raus. Erst danach wird hinzugefügt."
                />
              </div>
            )}
            {plan.add.map((pick) => (
              <TrackRow
                key={pick.track.id}
                pick={pick}
                compact
                onRemove={busy ? undefined : () => removePick(pick)}
              />
            ))}
          </Card>
        ) : (
          <Card className="p-5 text-muted md:p-6">Gerade nichts Passendes gefunden. Probier „Andere Vorschläge“.</Card>
        )}
      </div>
    </>
  );
}

function RefreshPanel({ health, onDone }: { health: PlaylistHealth; onDone: () => void }) {
  const playlist = health.playlist;
  const id = playlist.id;
  const backup = useStore((s) => s.auto.backups[id]);
  const [plan, setPlan] = useState<RefreshPlan>(() => planRefresh(health).plan);
  const [busy, setBusy] = useState<'apply' | 'undo' | null>(null);
  const mutationInFlight = useRef(false);

  const mutate = async (action: 'apply' | 'undo') => {
    if (mutationInFlight.current) return;
    if (action === 'apply') {
      if (!window.confirm(`„${playlist.name}“ auffrischen? ${fmt(plan.removed.length)} Songs fliegen raus, ${fmt(plan.add.length)} kommen neu dazu.`)) return;
    } else if (!backup || !window.confirm(`Die Originalversion von „${playlist.name}“ mit ${fmt(backup.uris.length)} Songs wiederherstellen?`)) return;

    mutationInFlight.current = true;
    setBusy(action);
    try {
      if (action === 'undo') await undoRefresh(id);
      else await applyRefresh(health, plan);
      void requestCatalog().catch(() => undefined);
      onDone();
    } catch (error) {
      toast(error instanceof Error ? error.message : 'Die Änderung konnte nicht gespeichert werden.', { tone: 'error' });
    } finally {
      mutationInFlight.current = false;
      setBusy(null);
    }
  };

  return (
    <>
      <div className="mt-5 flex flex-wrap gap-2.5">
        <Button variant="accent" busy={busy === 'apply'} disabled={busy !== null || (!plan.removed.length && !plan.add.length)} onClick={() => void mutate('apply')}>
          Jetzt auffrischen
        </Button>
        <Button variant="white" disabled={busy !== null} icon={<Shuffle aria-hidden="true" className="size-4" />} onClick={() => setPlan(planRefresh(health).plan)}>
          Neu würfeln
        </Button>
        {backup && (
          <Button variant="ghost" busy={busy === 'undo'} disabled={busy !== null} onClick={() => void mutate('undo')}>
            Original wiederherstellen
          </Button>
        )}
      </div>

      <div className="mt-7 grid items-start gap-5 md:grid-cols-2">
        <Card className={`min-w-0 p-3 md:p-4 ${TRACK_TOUCH_TARGETS}`}>
          <div className="px-2 pt-1"><SectionTitle>Bleibt</SectionTitle></div>
          {plan.keep.length ? plan.keep.map((pick, index) => (
            <TrackRow key={`${pick.track.id}-${index}`} pick={pick} compact />
          )) : <p className="px-2 pb-2 text-sm text-muted">Kein Song bleibt im Vorschlag.</p>}
        </Card>
        <Card className={`min-w-0 p-3 md:p-4 ${TRACK_TOUCH_TARGETS}`}>
          <div className="px-2 pt-1"><SectionTitle>Neu dazu</SectionTitle></div>
          {plan.add.length ? plan.add.map((pick, index) => (
            <TrackRow
              key={pick.track.id}
              pick={pick}
              compact
              onRemove={busy ? undefined : () => setPlan((p) => ({ ...p, add: p.add.filter((_, i) => i !== index) }))}
            />
          )) : <p className="px-2 pb-2 text-sm text-muted">Keine neuen Songs im Vorschlag.</p>}
        </Card>
        <Card className="min-w-0 px-4 md:col-span-2 md:px-6">
          <details className="group">
            <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-3 py-2 text-sm font-semibold text-muted-2 [&::-webkit-details-marker]:hidden">
              Fliegt raus ({fmt(plan.removed.length)})
              <ChevronDown aria-hidden="true" className="size-4 shrink-0 transition group-open:rotate-180" />
            </summary>
            {plan.removed.length ? (
              <ul className="divide-y divide-line border-t border-line pb-2">
                {plan.removed.map((track, index) => (
                  <li key={`${track.id}-${index}`} className="flex min-w-0 items-center gap-3 py-2">
                    <Art src={track.album.image} className="size-11" />
                    <div className="min-w-0 text-muted">
                      <p className="break-words text-[15px] font-semibold">{track.name}</p>
                      <p className="break-words text-[13px]">{track.artists.map((artist) => artist.name).join(', ')}</p>
                    </div>
                  </li>
                ))}
              </ul>
            ) : <p className="pb-3 text-sm text-muted">Alle Songs können bleiben.</p>}
          </details>
        </Card>
      </div>
    </>
  );
}
