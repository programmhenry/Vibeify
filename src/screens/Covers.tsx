import { useMemo, useState } from 'react';
import { ImageIcon, Search } from 'lucide-react';
import { CoverStudio } from '../components/CoverStudio';
import { useOwnPlaylists } from '../components/PlaylistPicker';
import { Art, Card, cx } from '../components/ui';
import { go, useRoute } from '../lib/router';
import { useStore } from '../lib/store';

export function Covers() {
  const route = useRoute();
  const own = useOwnPlaylists();
  const playlists = useStore((s) => s.playlists);
  const [q, setQ] = useState('');
  const [picked, setPicked] = useState('');
  const selectedId = picked || route.query.get('id') || '';

  const images = useMemo(() => new Map(playlists.map((p) => [p.id, p.image])), [playlists]);
  const list = own.filter((p) => p.name.toLowerCase().includes(q.trim().toLowerCase()));
  const selected = own.find((p) => p.id === selectedId);

  const choose = (id: string) => {
    setPicked(id);
    go(`/cover?id=${encodeURIComponent(id)}`);
  };

  return (
    <div className="mx-auto max-w-[1160px] px-5 pt-8 pb-10 md:px-10 md:pt-14">
      <header>
        <h1 className="tight text-[40px] font-extrabold leading-none md:text-[64px]">Cover.</h1>
        <p className="mt-3 text-[17px] font-medium text-muted md:text-[19px]">
          Gib deinen Playlists ein Cover mit Foto, Filter und Schrift.
        </p>
      </header>

      <div className="mt-8 grid items-start gap-5 lg:grid-cols-[300px_minmax(0,1fr)] lg:gap-8">
        <Card className="p-3">
          <label className="relative block">
            <span className="sr-only">Playlist suchen</span>
            <Search className="pointer-events-none absolute left-3.5 top-1/2 size-4 -translate-y-1/2 text-muted-2" aria-hidden="true" />
            <input
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder="Playlist suchen"
              className="h-11 w-full rounded-full bg-line pl-10 pr-4 text-base text-ink placeholder:text-muted-2 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
            />
          </label>
          <ul className="mt-2 max-h-72 overflow-y-auto overscroll-contain lg:max-h-[560px]">
            {list.map((p) => (
              <li key={p.id}>
                <button
                  type="button"
                  aria-pressed={p.id === selectedId}
                  onClick={() => choose(p.id)}
                  className={cx(
                    'flex w-full items-center gap-3 rounded-xl px-2 py-1.5 text-left transition hover:bg-line focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-accent',
                    p.id === selectedId && 'bg-accent-soft',
                  )}
                >
                  <Art src={images.get(p.id)} className="size-11 shrink-0 rounded-lg" />
                  <span className="truncate text-[15px] font-medium">{p.name}</span>
                </button>
              </li>
            ))}
            {!list.length && <li className="px-2 py-6 text-center text-sm text-muted-2">Keine Playlist gefunden.</li>}
          </ul>
        </Card>

        <div className="min-w-0">
          {selected ? (
            <CoverStudio key={selected.id} playlistId={selected.id} name={selected.name} />
          ) : (
            <Card className="grid min-h-64 place-items-center p-8 text-center">
              <p className="flex flex-col items-center gap-3 text-[15px] font-medium text-muted-2">
                <ImageIcon className="size-7" aria-hidden="true" />
                Wähle links eine Playlist, um ihr Cover zu gestalten.
              </p>
            </Card>
          )}
        </div>
      </div>
    </div>
  );
}
