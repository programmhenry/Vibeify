import { useEffect, useRef, useState } from 'react';
import { Check, FastForward, Headphones, Square, X } from 'lucide-react';
import type { PickedTrack } from '../engine/types';
import { NO_DEVICE, previewTrack, stopPreview, usePreviewId } from '../lib/preview';
import { toast } from '../lib/store';
import { Art, Button, cx } from './ui';

export interface PreviewGroup {
  label: string;
  filter?: (p: PickedTrack) => boolean;
}

/**
 * „Durchhören“: spielt die Vorschläge nacheinander ab der besten Stelle.
 * Pro Song entscheiden: passt (weiter) oder raus. Tastatur: → passt, ← raus, ↓ 15 s weiter, Esc stopp.
 */
export function PreviewBar({ picks, onRemove, groups, hint }: { picks: PickedTrack[]; onRemove: (p: PickedTrack) => void; groups: PreviewGroup[]; hint: string }) {
  const [group, setGroup] = useState<PreviewGroup | null>(null);
  const [cur, setCur] = useState<string | null>(null);
  const playingId = usePreviewId();
  const queue = group ? picks.filter(group.filter ?? (() => true)) : [];
  const index = queue.findIndex((p) => p.track.id === cur);
  const current = index >= 0 ? queue[index] : undefined;

  // Wird ein anderer Song aus der Liste angetippt, läuft die Runde dort weiter.
  useEffect(() => {
    if (group && playingId && playingId !== cur && queue.some((p) => p.track.id === playingId)) setCur(playingId);
  }, [playingId]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (cur) document.querySelector(`[data-track-id="${cur}"]`)?.scrollIntoView({ block: 'center', behavior: 'smooth' });
  }, [cur]);

  const go = async (p: PickedTrack | undefined) => {
    if (!p) {
      setGroup(null);
      setCur(null);
      void stopPreview();
      toast('Durchgehört. Jetzt speichern oder hinzufügen.');
      return;
    }
    setCur(p.track.id);
    if (!(await previewTrack(p.track))) {
      toast(NO_DEVICE);
      setGroup(null);
      setCur(null);
    }
  };

  const start = (g: PreviewGroup) => {
    const q = picks.filter(g.filter ?? (() => true));
    setGroup(g);
    void go(q[0]);
  };
  const keep = () => void go(queue[index + 1]);
  const drop = () => {
    if (!current) return;
    const next = queue[index + 1];
    onRemove(current);
    void go(next);
  };
  const skip = (dir: 1 | -1 = 1) => current && void previewTrack(current.track, dir);
  const stop = () => {
    setGroup(null);
    setCur(null);
    void stopPreview();
  };

  const keys = useRef({ keep, drop, skip, stop });
  keys.current = { keep, drop, skip, stop };
  const active = !!group;
  useEffect(() => {
    if (!active) return;
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement | null;
      if (e.metaKey || e.ctrlKey || e.altKey || el?.closest('input, textarea, select, [contenteditable="true"]')) return;
      const k = keys.current;
      const map: Record<string, () => void> = {
        ArrowRight: k.keep,
        Enter: k.keep,
        ArrowLeft: k.drop,
        Backspace: k.drop,
        ArrowDown: () => k.skip(e.shiftKey ? -1 : 1),
        ' ': () => k.skip(e.shiftKey ? -1 : 1),
        Escape: k.stop,
      };
      const fn = map[e.key];
      if (!fn) return;
      e.preventDefault();
      if (!e.repeat) fn();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [active]);

  // Seite verlassen während einer Runde = Vorhören beenden.
  const activeRef = useRef(false);
  activeRef.current = active;
  useEffect(
    () => () => {
      if (activeRef.current) void stopPreview();
    },
    [],
  );

  if (!group) {
    const available = groups.map((g) => ({ g, n: picks.filter(g.filter ?? (() => true)).length })).filter((x) => x.n > 0);
    if (!available.length) return null;
    return (
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2 rounded-2xl bg-accent-soft px-3 py-2.5">
        {available.map(({ g, n }, i) => (
          <Button key={g.label} variant={i === 0 ? 'accent' : 'white'} icon={<Headphones aria-hidden="true" className="size-4" />} onClick={() => start(g)}>
            {g.label} ({n})
          </Button>
        ))}
        <span className="min-w-[200px] flex-1 text-[13px] leading-snug text-accent-ink">{hint}</span>
      </div>
    );
  }

  return (
    <div className="sticky top-3 z-20 flex flex-wrap items-center gap-3 rounded-2xl bg-ink p-3 text-white shadow-lift md:top-20">
      {current ? <Art src={current.track.album.image} className="size-12" /> : <div className="size-12 rounded-lg bg-white/10" />}
      <div className="min-w-0 flex-1">
        <div className="text-[12px] font-semibold uppercase tracking-wide text-white/60">
          Vorhören · {index >= 0 ? index + 1 : '–'} von {queue.length}
        </div>
        <div className="truncate text-[15px] font-semibold">{current?.track.name ?? 'Lädt …'}</div>
        <div className="truncate text-[13px] text-white/70">{current?.track.artists.map((a) => a.name).join(', ')}</div>
      </div>
      <div className="flex items-center gap-2">
        <BarButton label="Raus" hint="←" onClick={drop} className="bg-white/10 hover:bg-white/20">
          <X className="size-5" />
        </BarButton>
        <BarButton label="15 s weiter" hint="↓" onClick={() => skip()} className="bg-white/10 hover:bg-white/20">
          <FastForward className="size-5" fill="currentColor" />
        </BarButton>
        <BarButton label="Passt, nächster" hint="→" onClick={keep} className="bg-[#1FA971] hover:bg-[#23BF80]">
          <Check className="size-5" strokeWidth={2.6} />
        </BarButton>
        <BarButton label="Vorhören beenden" hint="Esc" onClick={stop} className="bg-transparent hover:bg-white/10">
          <Square className="size-4" fill="currentColor" />
        </BarButton>
      </div>
    </div>
  );
}

function BarButton({ label, hint, onClick, className, children }: { label: string; hint: string; onClick: () => void; className?: string; children: React.ReactNode }) {
  return (
    <button type="button" aria-label={label} title={`${label} (${hint})`} onClick={onClick} className={cx('grid size-11 place-items-center rounded-full transition active:scale-90', className)}>
      {children}
    </button>
  );
}
