import { useState } from 'react';
import { ExternalLink, Play, RefreshCw } from 'lucide-react';
import { CORE } from '../engine/core';
import { PRESETS } from '../engine/presets';
import { play } from '../lib/spotify';
import { buildCore, toast, useStore } from '../lib/store';
import { Button, Card, Cover, SectionTitle } from './ui';

const NONE = {} as Record<string, never>;

/** Feste Playlists: einmal anlegen, Vibeify frischt sie jede Woche auf. */
export function CorePlaylists() {
  const stored = useStore((s) => s.auto.core);
  const core = stored ?? NONE;
  const playlists = useStore((s) => s.playlists);
  const [busy, setBusy] = useState<string | null>(null);

  const run = async (id: string) => {
    setBusy(id);
    try {
      const entry = await buildCore(id);
      toast(core[id] ? `„${entry.name}“ ist frisch gemischt.` : `„${entry.name}“ ist in deinem Spotify und frischt sich ab jetzt jede Woche auf.`, { href: entry.url });
    } catch (e) {
      toast((e as Error).message, { tone: 'error' });
    } finally {
      setBusy(null);
    }
  };

  return (
    <section aria-labelledby="core">
      <SectionTitle>
        <span id="core">Feste Playlists</span>
      </SectionTitle>
      <p className="-mt-2 mb-4 max-w-2xl text-[15px] leading-snug text-muted">
        Playlists für jeden Tag, die nie alt werden: Jede Woche fliegt ein Teil raus und Neues kommt rein, aus deinen Likes, deinen alten Playlists zum Thema und aktuellen Trends. Was du selbst
        hinzufügst und deine Flammen bleiben immer drin.
      </p>
      <div className="grid grid-cols-2 gap-4 md:grid-cols-4 md:gap-5">
        {CORE.map((def) => {
          const preset = PRESETS.find((p) => p.id === def.id)!;
          const entry = core[def.id];
          const live = entry && entry.updated && playlists.some((p) => p.id === entry.id);
          const image = live ? playlists.find((p) => p.id === entry.id)?.image : undefined;
          return (
            <Card key={def.id} className="flex flex-col gap-3 p-3 md:p-4">
              {image ? <img src={image} alt="" className="aspect-square w-full rounded-2xl object-cover shadow-art" /> : <Cover title={preset.cover} palette={preset.palette} />}
              <div className="min-w-0">
                <div className="truncate text-[15px] font-semibold">{live ? entry.name : def.name}</div>
                <div className="text-[13px] leading-snug text-muted">
                  {live ? `Aufgefrischt ${new Date(entry.updated).toLocaleDateString('de-DE', { day: 'numeric', month: 'short' })} · wöchentlich` : preset.blurb}
                </div>
              </div>
              {live ? (
                <div className="mt-auto flex gap-1.5">
                  <Button
                    variant="accent"
                    className="flex-1 px-2"
                    icon={<Play className="size-3.5" fill="currentColor" />}
                    onClick={() => void play({ contextUri: `spotify:playlist:${entry.id}` }).then((ok) => !ok && toast('Öffne Spotify auf einem Gerät, dann spielt Vibeify dort ab.', { href: entry.url }))}
                  >
                    Hören
                  </Button>
                  <Button variant="white" className="px-3" aria-label="Jetzt neu mischen" title="Jetzt neu mischen" busy={busy === def.id} disabled={!!busy} onClick={() => void run(def.id)}>
                    <RefreshCw className="size-4" />
                  </Button>
                  <a href={entry.url} target="_blank" rel="noreferrer" aria-label="In Spotify öffnen" title="In Spotify öffnen" className="grid size-11 place-items-center rounded-full text-muted hover:text-ink">
                    <ExternalLink className="size-4" />
                  </a>
                </div>
              ) : (
                <Button variant="dark" className="mt-auto w-full" busy={busy === def.id} disabled={!!busy} onClick={() => void run(def.id)}>
                  Anlegen
                </Button>
              )}
            </Card>
          );
        })}
      </div>
    </section>
  );
}
