import { useEffect, useMemo, useRef, useState } from 'react';
import { ChevronDown, ChevronLeft, Shuffle } from 'lucide-react';
import { TrackRow } from '../components/TrackRow';
import { Art, Button, Card, Cover, Progress, SectionTitle, fmt } from '../components/ui';
import type { RefreshPlan } from '../engine/auto';
import { presetForPlaylistName } from '../engine/presets';
import { href } from '../lib/router';
import type { PlaylistInfo } from '../lib/spotify';
import {
  applyRefresh,
  getState,
  loadPlaylists,
  paletteFor,
  planRefresh,
  playlistHealth,
  toast,
  undoRefresh,
  useStore,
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
  const own = useMemo(
    () => playlists
      .filter((playlist) => playlist.ownerId === meId)
      .map((playlist) => ({ playlist, hasPreset: Boolean(presetForPlaylistName(playlist.name)) }))
      .sort((a, b) => Number(b.hasPreset) - Number(a.hasPreset))
      .map(({ playlist }) => playlist),
    [playlists, meId],
  );
  const followed = playlists.filter((playlist) => playlist.ownerId !== meId);
  const shares = useLoopShares(own);

  return (
    <div className={PAGE}>
      <header>
        <h1 className="tight text-[40px] font-extrabold leading-none md:text-[64px]">Playlists.</h1>
        <p className="mt-3 text-[17px] font-medium text-muted md:text-[19px]">Deine eigenen Playlists – mit Dauerschleife-Check.</p>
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
                    <p className="mt-0.5 text-[13px] text-muted">{fmt(playlist.total)} Songs</p>
                    {index < LIST_CHECK_LIMIT && <LoopShare share={shares[playlist.id]} />}
                  </div>
                  <a
                    href={href(`/playlist/${playlist.id}`)}
                    aria-label={`„${playlist.name}“ auffrischen`}
                    className="inline-flex min-h-11 items-center justify-center rounded-full bg-line px-3 text-[13px] font-semibold text-accent transition hover:bg-accent-soft sm:px-5 sm:text-[15px]"
                  >
                    Auffrischen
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

function PlaylistPreview({ playlist }: { playlist: PlaylistInfo }) {
  const id = playlist.id;
  const backup = useStore((s) => s.auto.backups[id]);
  const [preview, setPreview] = useState<{ health: PlaylistHealth; plan: RefreshPlan } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [revision, setRevision] = useState(0);
  const [busy, setBusy] = useState<'apply' | 'undo' | null>(null);
  const mutationInFlight = useRef(false);

  useEffect(() => {
    let active = true;
    const info = getState().playlists.find((p) => p.id === id);
    if (!info) return;
    void Promise.resolve().then(async () => {
      if (!active) return;
      try {
        const health = await playlistHealth(info);
        if (active) setPreview({ health, plan: planRefresh(health).plan });
      } catch (error) {
        if (active) setError(error instanceof Error ? error.message : 'Der Playlist-Check konnte nicht geladen werden.');
      }
    });
    return () => {
      active = false;
    };
  }, [id, revision]);

  const reload = () => {
    setPreview(null);
    setError(null);
    setRevision((current) => current + 1);
  };

  const mutate = async (action: 'apply' | 'undo') => {
    if (mutationInFlight.current) return;

    if (action === 'apply') {
      if (!preview) return;
      const { removed, add } = preview.plan;
      if (!window.confirm(`„${playlist.name}“ auffrischen? ${fmt(removed.length)} Songs fliegen raus, ${fmt(add.length)} kommen neu dazu.`)) return;
    } else {
      if (!backup || !window.confirm(`Die Originalversion von „${playlist.name}“ mit ${fmt(backup.uris.length)} Songs wiederherstellen?`)) return;
    }

    mutationInFlight.current = true;
    setBusy(action);
    try {
      if (action === 'undo') {
        await undoRefresh(id);
        void requestCatalog().catch(() => undefined);
      } else if (preview) {
        await applyRefresh(preview.health, preview.plan);
      }
    } catch (error) {
      toast(error instanceof Error ? error.message : 'Die Änderung konnte nicht gespeichert werden.', { tone: 'error' });
    } finally {
      mutationInFlight.current = false;
      setBusy(null);
      reload();
    }
  };

  const reshuffle = () => {
    if (!preview) return;
    try {
      setPreview({ health: preview.health, plan: planRefresh(preview.health).plan });
    } catch (error) {
      toast(error instanceof Error ? error.message : 'Die Vorschläge konnten nicht neu gemischt werden.', { tone: 'error' });
    }
  };

  const removeSuggestion = (index: number) => {
    setPreview((current) => current && {
      ...current,
      plan: { ...current.plan, add: current.plan.add.filter((_, i) => i !== index) },
    });
  };

  const plan = preview?.plan;
  return (
    <div className={PAGE}>
      <header className="flex flex-col gap-3 sm:flex-row sm:items-end sm:gap-7 md:gap-9">
        <div className="sm:hidden"><BackLink /></div>
        <div className="flex items-end gap-4 sm:contents">
          {playlistCover(playlist, true)}
          <div className="flex min-w-0 flex-1 flex-col gap-2">
            <div className="hidden sm:block"><BackLink /></div>
            <h1 className="tight break-words text-[28px] font-extrabold leading-none md:text-[56px]">{playlist.name}</h1>
            {preview && <p className="text-sm font-semibold text-loop-ink md:text-base">{Math.round(preview.health.loopShare * 100)} % Dauerschleife</p>}
          </div>
        </div>
      </header>

      <div className="mt-6 flex flex-wrap gap-2.5">
        <Button
          variant="accent"
          busy={busy === 'apply'}
          disabled={busy !== null || !plan || (!plan.removed.length && !plan.add.length)}
          onClick={() => void mutate('apply')}
        >
          Jetzt auffrischen
        </Button>
        <Button variant="white" disabled={busy !== null || !plan} icon={<Shuffle aria-hidden="true" className="size-4" />} onClick={reshuffle}>
          Neu würfeln
        </Button>
        {backup && (
          <Button variant="ghost" busy={busy === 'undo'} disabled={busy !== null} onClick={() => void mutate('undo')}>
            Original wiederherstellen
          </Button>
        )}
      </div>
      <p className="mt-3 max-w-2xl text-sm leading-relaxed text-muted">
        Banger (Flamme) und Vergessenes bleiben, totgehörte Songs werden ersetzt. Die alte Version wird gesichert.
      </p>

      {plan ? (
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
              <TrackRow key={pick.track.id} pick={pick} compact onRemove={busy ? undefined : () => removeSuggestion(index)} />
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
      ) : (
        <div className="mt-7">
          {error ? (
            <Card className="p-5 md:p-6">
              <p role="alert" className="text-muted">{error}</p>
              <Button variant="soft" className="mt-3" disabled={busy !== null} onClick={reload}>Erneut versuchen</Button>
            </Card>
          ) : <CatalogSkeleton />}
        </div>
      )}
    </div>
  );
}
