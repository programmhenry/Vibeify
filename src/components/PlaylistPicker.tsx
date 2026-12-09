import { useEffect, useMemo, useRef, useState } from 'react';
import { Plus, X } from 'lucide-react';
import * as spotify from '../lib/spotify';
import { byLastPlayed, loadPlaylists, useStore } from '../lib/store';
import { cx } from './ui';

const RECENT_KEY = 'vibeify.recentTargets';
export const recentTargets = (): string[] => {
  try {
    return JSON.parse(localStorage.getItem(RECENT_KEY) ?? '[]');
  } catch {
    return [];
  }
};
export const rememberTarget = (id: string) => localStorage.setItem(RECENT_KEY, JSON.stringify([id, ...recentTargets().filter((x) => x !== id)].slice(0, 8)));

export interface Target {
  id: string;
  name: string;
}

/** Eigene Playlists (zuletzt benutzte zuerst) für „In Playlist“. */
export function useOwnPlaylists(): Target[] {
  const playlists = useStore((s) => s.playlists);
  const plays = useStore((s) => s.playlistPlays);
  const meId = useStore((s) => s.me?.id);
  return useMemo(() => {
    const own = byLastPlayed(
      playlists.filter((p) => p.ownerId === meId),
      plays,
    );
    const recent = recentTargets();
    const rank = (id: string) => (recent.includes(id) ? recent.indexOf(id) : 99);
    return [...own].sort((a, b) => rank(a.id) - rank(b.id)).map((p) => ({ id: p.id, name: p.name }));
  }, [playlists, plays, meId]);
}

/** Auswahl mit Suche; 1–9 wählt direkt, Enter nimmt den ersten Treffer, Esc schließt. */
export function PlaylistPicker({ onPick, onClose, title }: { onPick: (t: Target) => void; onClose: () => void; title?: string }) {
  const all = useOwnPlaylists();
  const [q, setQ] = useState('');
  const [creating, setCreating] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => input.current?.focus(), []);
  const list = all.filter((p) => p.name.toLowerCase().includes(q.trim().toLowerCase())).slice(0, 30);

  const create = async () => {
    const name = q.trim();
    if (!name || creating) return;
    setCreating(true);
    try {
      const p = await spotify.createPlaylist(name, 'Beim Entdecken in Vibeify zusammengestellt. · Vibeify');
      rememberTarget(p.id);
      onPick({ id: p.id, name });
      void loadPlaylists();
    } finally {
      setCreating(false);
    }
  };

  return (
    <div
      className="flex max-h-[min(520px,80dvh)] flex-col rounded-3xl bg-white p-4 shadow-lift"
      onKeyDown={(e) => {
        if (e.key === 'Escape') onClose();
        else if (e.key === 'Enter') {
          e.preventDefault();
          if (list[0]) onPick(list[0]);
          else void create();
        } else if (/^[1-9]$/.test(e.key) && !q) {
          const t = list[Number(e.key) - 1];
          if (t) {
            e.preventDefault();
            onPick(t);
          }
        }
        e.stopPropagation();
      }}
    >
      {title && <div className="mb-2 truncate px-1 text-[15px] font-bold">{title}</div>}
      <div className="flex items-center gap-2">
        <input
          ref={input}
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder="In welche Playlist? Suchen oder neuen Namen tippen"
          className="min-w-0 flex-1 rounded-xl border border-line bg-[#F7F7F9] px-3 py-2.5 text-[15px] outline-none focus:border-accent"
        />
        <button type="button" aria-label="Schließen" onClick={onClose} className="grid size-10 place-items-center rounded-full text-muted hover:text-ink">
          <X className="size-5" />
        </button>
      </div>
      <ul className="mt-2 flex-1 overflow-y-auto">
        {list.map((p, i) => (
          <li key={p.id}>
            <button type="button" onClick={() => onPick(p)} className="flex w-full items-center gap-3 rounded-xl px-2 py-2 text-left hover:bg-[#F7F7F9]">
              <span className={cx('grid size-6 shrink-0 place-items-center rounded-md text-[12px] font-semibold', i < 9 && !q ? 'bg-line text-muted' : 'text-transparent')}>{i + 1}</span>
              <span className="truncate text-[15px] font-medium">{p.name}</span>
            </button>
          </li>
        ))}
        {q.trim() && !all.some((p) => p.name.toLowerCase() === q.trim().toLowerCase()) && (
          <li>
            <button type="button" disabled={creating} onClick={() => void create()} className="flex w-full items-center gap-3 rounded-xl px-2 py-2 text-left font-semibold text-accent hover:bg-accent-soft">
              <Plus className="size-5" /> Neue Playlist „{q.trim()}“
            </button>
          </li>
        )}
      </ul>
    </div>
  );
}
