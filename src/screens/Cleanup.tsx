import { useEffect, useMemo, useRef, useState } from 'react';
import { Art, Button, Card, Cover, SectionTitle, fmt } from '../components/ui';
import { findDuplicates, findUnavailable, timeCapsules, type DuplicateGroup, type TimeCapsule } from '../engine/cleanup';
import { presetForPlaylistName } from '../engine/presets';
import type { Track } from '../engine/types';
import { getState, markGuide, paletteFor, saveCapsule, toast, unlike, useStore } from '../lib/store';

const PREVIEW_LIMIT = 8;
type Removal = 'duplicates' | 'unavailable' | string[];

function songCount(count: number) {
  return `${fmt(count)} ${count === 1 ? 'Song' : 'Songs'}`;
}

function versionLabel(track: Track) {
  const year = new Date(track.addedAt).getUTCFullYear();
  const sampler = track.album.type === 'compilation' ? ' · Sampler' : '';
  return `${track.album.name || 'Unbekanntes Album'}${track.explicit ? ' · explizit' : ''}${sampler}${year > 1970 ? ` · geliked ${year}` : ''}`;
}

export function Cleanup() {
  useEffect(() => {
    if (!getState().auto.guide?.cleaned) markGuide({ cleaned: true });
  }, []);
  const library = useStore((s) => s.library);
  const dna = useStore((s) => s.dna);
  const playlists = useStore((s) => s.playlists);
  const meId = useStore((s) => s.me?.id);
  const [choices, setChoices] = useState<Record<string, string>>({});
  const [showAll, setShowAll] = useState(false);
  const [removing, setRemoving] = useState<Removal | null>(null);
  const removalInFlight = useRef(false);

  const duplicates = useMemo(() => findDuplicates(library), [library]);
  const unavailable = useMemo(() => findUnavailable(library), [library]);
  const capsules = useMemo(() => timeCapsules(library, dna), [library, dna]);
  const matchingPlaylists = playlists.filter((p) => p.ownerId === meId && presetForPlaylistName(p.name)).length;
  const visibleGroups = showAll ? duplicates : duplicates.slice(0, PREVIEW_LIMIT);

  const keptVersion = (group: DuplicateGroup) =>
    group.tracks.find((track) => track.id === choices[group.key]) ?? group.keep;

  const merge = (groups: DuplicateGroup[], action: Removal) => {
    const tracks = groups.flatMap((group) => {
      const keep = keptVersion(group);
      return group.tracks.filter((track) => track.id !== keep.id && track.uri !== keep.uri);
    });
    return removeLikes(tracks, action);
  };

  const removeLikes = async (tracks: Track[], action: Removal) => {
    const unique = [...new Map(tracks.map((track) => [track.uri, track])).values()];
    if (removalInFlight.current || !unique.length) return;
    const count = songCount(unique.length);
    const keepNotice = action === 'unavailable' ? '' : ' Die gewählte Version bleibt.';
    if (!window.confirm(`${count} aus deinen Likes entfernen?${keepNotice}`)) return;

    removalInFlight.current = true;
    setRemoving(action);
    try {
      await unlike(unique);
      toast(`${count} aus deinen Likes entfernt.`);
    } catch (error) {
      toast(error instanceof Error ? error.message : 'Die Songs konnten nicht entfernt werden.', { tone: 'error' });
    } finally {
      removalInFlight.current = false;
      setRemoving(null);
    }
  };

  return (
    <div className="mx-auto max-w-[1160px] px-5 pt-8 md:px-10 md:pt-14">
      <header>
        <h1 className="tight text-[40px] font-extrabold leading-none md:text-[64px]">Aufräumen.</h1>
        <p className="mt-3 text-[17px] font-medium text-muted md:text-[19px]">
          Ordnung in {fmt(library.length)} Songs. Nichts wird gelöscht, ohne dass du es bestätigst.
        </p>
      </header>

      <dl className="mt-8 grid gap-3 md:grid-cols-3 md:gap-5">
        {[
          { label: 'Doppelte Songs', count: fmt(duplicates.length) },
          { label: 'Nicht mehr verfügbar', count: fmt(unavailable.length) },
          { label: 'Playlists zum Auffrischen', count: meId && playlists.length ? fmt(matchingPlaylists) : '–', className: 'text-loop-ink' },
        ].map(({ label, count, className }) => (
          <Card key={label} className="p-5 md:p-6">
            <div className="flex items-center justify-between gap-3 md:flex-col md:items-start md:gap-1">
              <dt className="text-sm font-semibold text-muted">{label}</dt>
              <dd className={`tight-2 text-[30px] font-bold leading-none md:text-[40px] ${className ?? ''}`}>{count}</dd>
            </div>
          </Card>
        ))}
      </dl>

      <section className="mt-12 md:mt-14">
        <SectionTitle>Zeitkapseln</SectionTitle>
        {capsules.length ? (
          <div className="no-scrollbar -mx-5 flex gap-3 overflow-x-auto px-5 pb-3 md:mx-0 md:grid md:grid-cols-6 md:gap-4 md:overflow-visible md:px-0">
            {capsules.map((capsule) => <CapsuleCard key={capsule.id} capsule={capsule} />)}
          </div>
        ) : (
          <Card className="p-5 text-muted md:p-6">Hier entstehen Zeitkapseln aus deinen Likes.</Card>
        )}
      </section>

      <section className="mt-10 md:mt-14">
        <Card className="p-5 md:p-7">
          <SectionTitle>Doppelte Songs</SectionTitle>
          {duplicates.length ? (
            <>
              <p className="-mt-1 mb-3 max-w-2xl text-sm leading-relaxed text-muted">
                Vibeify wählt automatisch: die normale Version vom Album oder der Single des Künstlers statt Sampler wie „Winterhits“, und immer die explizite statt der zensierten. Du musst nichts einzeln
                durchgehen, ein Klick auf „Alle zusammenführen“ reicht. Wer will, ändert die Auswahl vorher.
              </p>
              <ul id="cleanup-duplicates" className="divide-y divide-line">
                {visibleGroups.map((group) => {
                  const keep = keptVersion(group);
                  return (
                    <li key={group.key} className="grid gap-3 py-4 first:pt-1 lg:grid-cols-[minmax(0,1fr)_auto] lg:items-end lg:gap-5">
                      <div className="min-w-0">
                        <div className="flex min-w-0 items-center gap-3">
                          <Art src={group.keep.album.image} className="size-11" />
                          <p className="min-w-0 break-words text-[15px] font-semibold">
                            {group.keep.name}{group.keep.artists.length > 0 && ` – ${group.keep.artists.map((artist) => artist.name).join(', ')}`}
                          </p>
                        </div>
                        <fieldset disabled={removing !== null} className="mt-3 min-w-0">
                          <legend className="mb-1.5 text-[13px] font-medium text-muted">Version behalten</legend>
                          <div className="flex flex-wrap gap-1 rounded-xl bg-line p-1">
                            {group.tracks.map((track) => (
                              <label key={track.id} className="min-w-0 max-w-full">
                                <input
                                  type="radio"
                                  className="peer sr-only"
                                  name={`cleanup-duplicate-${group.key}`}
                                  checked={keep.id === track.id}
                                  onChange={() => setChoices((current) => ({ ...current, [group.key]: track.id }))}
                                />
                                <span className="flex min-h-11 cursor-pointer items-center rounded-[9px] px-3 py-1 text-[13px] text-muted-2 [overflow-wrap:anywhere] peer-checked:bg-white peer-checked:font-semibold peer-checked:text-ink peer-checked:shadow-sm peer-focus-visible:outline-2 peer-focus-visible:-outline-offset-2 peer-focus-visible:outline-accent peer-disabled:cursor-default">
                                  {versionLabel(track)}
                                </span>
                              </label>
                            ))}
                          </div>
                        </fieldset>
                      </div>
                      <Button
                        variant="soft"
                        className="justify-self-start text-[13px] lg:justify-self-end"
                        busy={Array.isArray(removing) && removing.includes(group.key)}
                        disabled={removing !== null}
                        onClick={() => void merge([group], [group.key])}
                      >
                        Zusammenführen
                      </Button>
                    </li>
                  );
                })}
              </ul>
              <div className="mt-2 flex flex-wrap items-center gap-2">
                <Button variant="dark" busy={removing === 'duplicates'} disabled={removing !== null} onClick={() => void merge(duplicates, 'duplicates')}>
                  {duplicates.length === 1 ? 'Zusammenführen' : `Alle ${fmt(duplicates.length)} nach Regel zusammenführen`}
                </Button>
                {duplicates.length > PREVIEW_LIMIT && (
                  <Button variant="ghost" aria-expanded={showAll} aria-controls="cleanup-duplicates" onClick={() => setShowAll((current) => !current)}>
                    {showAll ? 'Weniger anzeigen' : 'Alle anzeigen'}
                  </Button>
                )}
              </div>
            </>
          ) : (
            <p className="text-muted">Keine doppelten Songs gefunden.</p>
          )}
        </Card>
      </section>

      <section className="mt-6">
        <Card className="p-5 md:p-7">
          <SectionTitle>Nicht mehr verfügbar</SectionTitle>
          {unavailable.length ? (
            <>
              <ul className="divide-y divide-line">
                {unavailable.map((track) => (
                  <li key={track.id} className="flex items-center gap-3 py-2">
                    <Art src={track.album.image} className="size-11 opacity-60" />
                    <div className="min-w-0 text-muted">
                      <p className="break-words text-[15px] font-semibold">{track.name}</p>
                      <p className="break-words text-[13px]">{track.artists.map((artist) => artist.name).join(', ')}</p>
                    </div>
                  </li>
                ))}
              </ul>
              <Button
                variant="soft"
                className="mt-4"
                busy={removing === 'unavailable'}
                disabled={removing !== null}
                onClick={() => void removeLikes(unavailable, 'unavailable')}
              >
                Aus Likes entfernen ({fmt(unavailable.length)})
              </Button>
            </>
          ) : (
            <p className="text-muted">Alles verfügbar.</p>
          )}
        </Card>
      </section>
    </div>
  );
}

function CapsuleCard({ capsule }: { capsule: TimeCapsule }) {
  const playlistName = `Zeitkapsel ${capsule.label}`;
  const saved = useStore((s) => s.saved.some((mix) => mix.kind === 'capsule' && mix.name === playlistName));
  const [busy, setBusy] = useState(false);
  const [created, setCreated] = useState(false);
  const isSaved = saved || created;

  const create = async () => {
    setBusy(true);
    try {
      const result = await saveCapsule(capsule.label, capsule.tracks);
      setCreated(true);
      toast(`„${playlistName}“ ist in deinem Spotify.`, { href: result.url });
    } catch (error) {
      toast(error instanceof Error ? error.message : 'Die Zeitkapsel konnte nicht erstellt werden.', { tone: 'error' });
    } finally {
      setBusy(false);
    }
  };

  return (
    <Card className="flex w-[150px] shrink-0 flex-col gap-3 p-3 md:w-auto">
      <Cover title={capsule.label} palette={paletteFor(capsule.label)} size="sm" />
      <p className="flex-1 text-[13px] font-medium text-muted">
        {songCount(capsule.tracks.length)}
        {capsule.vibe && <> · <span className="capitalize">{capsule.vibe}</span></>}
      </p>
      <Button className="w-full px-2 text-[13px]" variant="soft" busy={busy} disabled={isSaved} onClick={() => void create()}>
        {isSaved ? 'Gespeichert' : 'Erstellen'}
      </Button>
    </Card>
  );
}
