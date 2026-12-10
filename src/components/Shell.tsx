import type { ReactNode } from 'react';
import { Compass, Home, ImagePlus, ListMusic, Music2, Sparkles, Trash2 } from 'lucide-react';
import { href, useRoute } from '../lib/router';
import { etaText, rateEta } from '../lib/progress';
import { useStore, type State } from '../lib/store';
import { cx, fmt } from './ui';

const TABS = [
  { id: '', label: 'Start', icon: Home },
  { id: 'mixe', label: 'Mixe', icon: Music2 },
  { id: 'entdecken', label: 'Entdecken', icon: Compass },
  { id: 'aufraeumen', label: 'Aufräumen', icon: Trash2 },
  { id: 'playlists', label: 'Playlists', icon: ListMusic },
  { id: 'cover', label: 'Cover', icon: ImagePlus },
];

function activeTab(path: string[]) {
  const p = path[0] ?? '';
  if (p === 'mix') return 'mixe';
  if (p === 'playlist') return 'playlists';
  return p;
}

export function Shell({ children }: { children: ReactNode }) {
  const route = useRoute();
  const active = activeTab(route.path);
  const me = useStore((s) => s.me);
  const dna = useStore((s) => s.dna_progress);
  const syncing = useStore((s) => s.syncing);
  const toast = useStore((s) => s.toast);

  return (
    <div className="min-h-dvh">
      <nav aria-label="Hauptnavigation" className="glass sticky top-0 z-30 hidden border-b border-black/[0.06] md:block">
        <div className="mx-auto flex max-w-[1160px] items-center justify-between gap-4 px-10 py-3.5">
          <a href={href('/')} className="text-xl font-extrabold tracking-[-0.04em]">
            vibeify
          </a>
          <div className="flex gap-0.5 rounded-full bg-black/5 p-[3px] text-[13px] font-medium">
            {TABS.map((t) => (
              <a
                key={t.id}
                href={href(`/${t.id}`)}
                className={cx('rounded-full px-[18px] py-[7px] transition', active === t.id ? 'bg-white shadow-[0_1px_3px_rgba(0,0,0,0.12)]' : 'text-muted-2 hover:text-ink')}
              >
                {t.label}
              </a>
            ))}
          </div>
          <div className="flex items-center gap-3">
            <BackgroundWork dna={dna} syncing={syncing} />
            <Avatar name={me?.name} image={me?.image} />
          </div>
        </div>
      </nav>

      <header className="flex items-center justify-between px-5 pt-[max(env(safe-area-inset-top),14px)] md:hidden">
        <a href={href('/')} className="text-lg font-extrabold tracking-[-0.04em]">
          vibeify
        </a>
        <div className="flex items-center gap-2">
          <BackgroundWork dna={dna} syncing={syncing} />
          <Avatar name={me?.name} image={me?.image} />
        </div>
      </header>

      <main className="pb-safe">{children}</main>

      <nav aria-label="Tabs" className="glass fixed inset-x-0 bottom-0 z-30 grid grid-cols-5 border-t border-black/[0.08] pb-[env(safe-area-inset-bottom)] pt-2 md:hidden">
        {TABS.map((t) => {
          const Icon = t.icon;
          const on = active === t.id;
          return (
            <a key={t.id} href={href(`/${t.id}`)} className={cx('flex min-h-[50px] flex-col items-center gap-1 text-[10px] font-medium', on ? 'text-accent' : 'text-[#8E8E93]')}>
              <Icon className="size-6" strokeWidth={on ? 2.3 : 1.9} />
              {t.label}
            </a>
          );
        })}
      </nav>

      {toast && (
        <div role="status" className="fixed inset-x-0 bottom-[calc(env(safe-area-inset-bottom)+96px)] z-40 flex justify-center px-4 md:bottom-8">
          <div className={cx('flex max-w-md items-center gap-3 rounded-2xl px-5 py-3.5 text-sm font-medium text-white shadow-lift', toast.tone === 'error' ? 'bg-loop-ink' : 'bg-ink')}>
            <Sparkles className="size-4 shrink-0" />
            <span>{toast.text}</span>
            {toast.href && (
              <a href={toast.href} target="_blank" rel="noreferrer" className="shrink-0 font-semibold text-[#B7B0FF]">
                Öffnen
              </a>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

function Avatar({ name, image }: { name?: string; image?: string }) {
  return image ? (
    <img src={image} alt="" className="size-8 rounded-full object-cover" />
  ) : (
    <div className="grid size-8 place-items-center rounded-full bg-ink text-[13px] font-semibold text-white">{name?.[0]?.toUpperCase() ?? '·'}</div>
  );
}

function BackgroundWork({ dna, syncing }: { dna: State['dna_progress']; syncing: boolean }) {
  if (dna.paused && dna.done < dna.total)
    return (
      <span className="flex items-center gap-2 rounded-full bg-white px-3 py-1.5 text-xs font-medium text-muted-2 shadow-card" title="Das kostenlose KI-Tageslimit ist erreicht. Beim nächsten Öffnen (ab morgen) geht es automatisch weiter.">
        <span className="size-1.5 rounded-full bg-loop" />
        Song-DNA {fmt(dna.done)} / {fmt(dna.total)} · morgen weiter
      </span>
    );
  if (dna.running) {
    const eta = dna.startedAt
      ? etaText({ label: '', pct: dna.done / Math.max(1, dna.total), etaSec: (() => {
          const ms = rateEta(Date.now() - dna.startedAt, dna.done - (dna.startDone ?? 0), dna.total - (dna.startDone ?? 0));
          return ms === null ? null : Math.round(ms / 1000);
        })() })
      : '';
    return (
      <span className="flex items-center gap-2 rounded-full bg-white px-3 py-1.5 text-xs font-medium text-muted-2 shadow-card" title="Gemini analysiert Energie, Stimmung und Genre jedes Songs">
        <span className="size-1.5 animate-pulse rounded-full bg-accent" />
        Song-DNA {fmt(dna.done)} / {fmt(dna.total)}
        {eta && dna.done > (dna.startDone ?? 0) ? <span className="text-muted max-sm:hidden">· {eta}</span> : null}
      </span>
    );
  }
  if (syncing)
    return (
      <span className="flex items-center gap-2 rounded-full bg-white px-3 py-1.5 text-xs font-medium text-muted-2 shadow-card">
        <span className="size-1.5 animate-pulse rounded-full bg-go" />
        Abgleich
      </span>
    );
  return null;
}
