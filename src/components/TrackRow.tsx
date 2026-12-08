import { ArrowLeftRight, Play, X } from 'lucide-react';
import type { PickedTrack } from '../engine/types';
import { play } from '../lib/spotify';
import { toast, toggleBanger, useStore } from '../lib/store';
import { Art, FlameButton, StatusChip, cx } from './ui';

function yearLabel(addedAt: string) {
  const y = new Date(addedAt).getFullYear();
  return y > 2000 ? ` · ${y}` : '';
}

export function TrackRow({
  pick,
  index,
  onSwap,
  onRemove,
  compact,
}: {
  pick: PickedTrack;
  index?: number;
  onSwap?: () => void;
  onRemove?: () => void;
  compact?: boolean;
}) {
  const banger = useStore((s) => !!s.feedback.bangers[pick.track.id]);
  const viral = useStore((s) => s.dna[pick.track.id]?.viral === 2);
  const t = pick.track;

  const chip =
    pick.source === 'discovery' ? (
      <StatusChip status="discovery" label={pick.reason ? shortReason(pick.reason) : 'Neu'} />
    ) : viral && pick.status !== 'loop' ? (
      <StatusChip status="viral" label="TikTok-Banger" />
    ) : (
      <StatusChip status={pick.status} label={pick.status === 'forgotten' ? `Vergessen${yearLabel(t.addedAt)}` : undefined} />
    );

  const onPlay = async () => {
    const ok = await play({ uris: [t.uri], positionMs: 30_000 }).catch(() => false);
    if (!ok) toast('Öffne Spotify auf einem Gerät, dann spielt Vibeify dort ab.', { href: `https://open.spotify.com/track/${t.id}` });
  };

  return (
    <div className="group flex items-center gap-3 rounded-xl px-2 py-2 transition hover:bg-[#F7F7F9] md:gap-3.5 md:px-3">
      {index !== undefined && !compact && <span className="hidden w-5 text-right text-[13px] text-faint md:block">{index + 1}</span>}
      <button type="button" onClick={onPlay} aria-label={`${t.name} abspielen`} className="relative shrink-0">
        <Art src={t.album.image} className="size-11" />
        <span className="absolute inset-0 grid place-items-center rounded-lg bg-black/40 text-white opacity-0 transition group-hover:opacity-100">
          <Play className="size-4" fill="currentColor" />
        </span>
      </button>
      <div className="min-w-0 flex-1">
        <div className="truncate text-[15px] font-semibold">{t.name}</div>
        <div className="flex items-center gap-1.5 truncate text-[13px] text-muted">
          <span className="md:hidden">{chip}</span>
          <span className="truncate">{t.artists.map((a) => a.name).join(', ')}</span>
        </div>
      </div>
      <span className="hidden md:block">{chip}</span>
      <FlameButton on={banger} onClick={() => toggleBanger(t.id)} />
      {onSwap && (
        <button type="button" aria-label="Song tauschen" onClick={onSwap} className={cx('hidden size-10 shrink-0 place-items-center rounded-full text-faint hover:text-ink md:grid')}>
          <ArrowLeftRight className="size-[18px]" />
        </button>
      )}
      {onRemove && (
        <button type="button" aria-label="Aus dem Mix nehmen" onClick={onRemove} className="grid size-10 shrink-0 place-items-center rounded-full text-faint hover:text-ink">
          <X className="size-[18px]" />
        </button>
      )}
    </div>
  );
}

function shortReason(r: string) {
  return r.length > 22 ? `${r.slice(0, 21)}…` : r;
}
