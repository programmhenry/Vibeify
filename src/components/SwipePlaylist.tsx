import { useEffect, useRef, useState } from 'react';
import { ListMusic, Sparkles } from 'lucide-react';
import type { Track } from '../engine/types';
import { monthName } from '../engine/auto';
import * as spotify from '../lib/spotify';
import { go } from '../lib/router';
import { saveMix, toast } from '../lib/store';
import { Button } from './ui';

// Swipe-Playlist: Funde landen live in einer eigenen Playlist (z. B. „Mein Dezember“).
// Danach „Darauf aufbauen“: Erweitern schlägt im Vibe dieser Funde weitere Songs vor.
const KEY = 'vibeify.swipePlaylist';
interface Target {
  id: string;
  url: string;
  name: string;
  uris: string[]; // was Vibeify dort eingetragen hat (in Reihenfolge)
}
const loadTarget = (): Target | null => {
  try {
    return JSON.parse(localStorage.getItem(KEY) ?? 'null');
  } catch {
    return null;
  }
};
const saveTarget = (t: Target | null) => (t ? localStorage.setItem(KEY, JSON.stringify(t)) : localStorage.removeItem(KEY));
const defaultName = () => `Mein ${monthName(new Date()).split(' ')[0]}`;

export function SwipePlaylist({ kept }: { kept: Track[] }) {
  const [target, setTarget] = useState<Target | null>(loadTarget);
  const [name, setName] = useState(defaultName);
  const [busy, setBusy] = useState(false);
  const syncing = useRef(Promise.resolve());

  // Neue Funde anhängen, rückgängig gemachte wieder herausnehmen – nacheinander, nie parallel.
  useEffect(() => {
    if (!target) return;
    syncing.current = syncing.current.then(async () => {
      const cur = loadTarget();
      if (!cur || cur.id !== target.id) return;
      // Nur Funde dieser Sitzung zählen; ältere Einträge bleiben unangetastet.
      const keptUris = kept.map((t) => t.uri);
      const add = [...keptUris].reverse().filter((u) => !cur.uris.includes(u));
      const sessionUris = new Set(sessionAdded);
      const remove = cur.uris.filter((u) => sessionUris.has(u) && !keptUris.includes(u));
      try {
        if (add.length) {
          await spotify.appendItems(cur.id, add);
          add.forEach((u) => sessionAdded.add(u));
          cur.uris = [...cur.uris, ...add];
        }
        if (remove.length) {
          // Nur zurücknehmen, wenn in Spotify niemand sonst etwas geändert hat.
          // Lokale Dateien oder Podcasts in der Playlist: nie überschreiben, sonst gingen sie verloren.
          const { uris, unsupported } = await spotify.playlistSnapshot(cur.id);
          const next = cur.uris.filter((u) => !remove.includes(u));
          if (unsupported === 0 && next.length && uris.join() === cur.uris.join()) {
            await spotify.replaceItems(cur.id, next);
            cur.uris = next;
            remove.forEach((u) => sessionAdded.delete(u));
          }
        }
        saveTarget(cur);
        setTarget({ ...cur });
      } catch (e) {
        toast((e as Error).message, { tone: 'error' });
      }
    });
  }, [kept, target?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  const create = async () => {
    const title = name.trim() || defaultName();
    setBusy(true);
    try {
      const saved = await saveMix({
        key: 'finds',
        intent: { name: title, description: 'Beim Swipen in Vibeify gefunden.', energy: [1, 5], genres: [], scenes: [], moods: [], loopShare: 0, discoveryShare: 0, length: kept.length, curve: 'flat' },
        picks: [...kept].reverse().map((t) => ({ track: t, status: 'forgotten', score: 1, source: 'discovery' })),
        palette: { bg: '#1FA971', dot: '#4FD39B', ink: '#FFFFFF' },
        cover: title,
      });
      const uris = [...kept].reverse().map((t) => t.uri);
      uris.forEach((u) => sessionAdded.add(u));
      const t: Target = { id: saved.playlistId, url: saved.url ?? `https://open.spotify.com/playlist/${saved.playlistId}`, name: title, uris };
      saveTarget(t);
      setTarget(t);
      toast(`„${title}“ ist in deinem Spotify. Jeder weitere Fund landet direkt dort.`, { href: t.url });
    } catch (e) {
      toast((e as Error).message, { tone: 'error' });
    } finally {
      setBusy(false);
    }
  };

  const finish = () => {
    saveTarget(null);
    setTarget(null);
    sessionAdded.clear();
  };

  return (
    <div className="rounded-3xl bg-white p-6 shadow-card">
      <div className="flex items-baseline justify-between gap-3">
        <h2 className="tight-2 text-xl font-bold">{target ? target.name : 'Deine Funde'}</h2>
        <span className="text-sm text-muted">{target ? `${target.uris.length} Songs in Spotify` : `${kept.length} Songs`}</span>
      </div>

      {target ? (
        <>
          <p className="mt-2 text-sm leading-relaxed text-muted">Läuft live mit: Jeder Song, den du behältst, landet direkt in „{target.name}“. Rückgängig nimmt ihn wieder raus.</p>
          <div className="mt-4 flex flex-col gap-2">
            <Button variant="dark" icon={<Sparkles aria-hidden="true" className="size-4" />} onClick={() => go(`/playlist/${target.id}`)} disabled={target.uris.length < 3}>
              Darauf aufbauen
            </Button>
            <div className="flex gap-2">
              <a href={target.url} target="_blank" rel="noreferrer" className="flex-1">
                <Button variant="white" className="w-full" icon={<ListMusic aria-hidden="true" className="size-4" />}>
                  In Spotify
                </Button>
              </a>
              <Button variant="ghost" className="flex-1" onClick={finish}>
                Neue Playlist
              </Button>
            </div>
          </div>
          <p className="mt-3 text-[13px] leading-snug text-muted">„Darauf aufbauen“ schlägt im Vibe deiner Funde weitere Songs vor, zum Vorhören und Aussortieren. Ab 3 Songs.</p>
        </>
      ) : (
        <>
          {kept.length > 0 && (
            <ul className="mt-3 flex max-h-[220px] flex-col gap-1 overflow-y-auto">
              {kept.map((t) => (
                <li key={t.id} className="flex items-center gap-3 py-1.5">
                  <img src={t.album.image} alt="" className="size-10 rounded-md object-cover" />
                  <div className="min-w-0">
                    <div className="truncate text-sm font-semibold">{t.name}</div>
                    <div className="truncate text-[13px] text-muted">{t.artists.map((a) => a.name).join(', ')}</div>
                  </div>
                </li>
              ))}
            </ul>
          )}
          <p className="mt-2 text-sm leading-relaxed text-muted">
            Bau dir beim Swipen eine Playlist: Name eingeben, anlegen, und alles, was du behältst, landet live darin. Danach baut Vibeify darauf auf.
          </p>
          <div className="mt-4 flex gap-2">
            <input
              value={name}
              onChange={(e) => setName(e.target.value)}
              aria-label="Name der Playlist"
              className="min-w-0 flex-1 rounded-xl border border-line bg-[#F7F7F9] px-3 text-[15px] font-medium outline-none focus:border-accent"
            />
            <Button variant="dark" busy={busy} disabled={!kept.length} onClick={() => void create()}>
              Anlegen
            </Button>
          </div>
          {!kept.length && <p className="mt-2 text-[13px] text-muted">Erst ein paar Songs behalten (→), dann anlegen.</p>}
        </>
      )}
    </div>
  );
}

// Was in dieser Sitzung über die Swipe-Playlist eingetragen wurde (nur das darf Rückgängig wieder entfernen).
const sessionAdded = new Set<string>();
