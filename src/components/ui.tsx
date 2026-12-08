import type { ButtonHTMLAttributes, ReactNode } from 'react';
import { Flame, Loader2 } from 'lucide-react';
import type { Palette } from '../lib/store';
import type { Status } from '../engine/types';
import { etaText, type ProgressInfo } from '../lib/progress';

export function cx(...c: (string | false | null | undefined)[]) {
  return c.filter(Boolean).join(' ');
}

export function Card({ children, className }: { children: ReactNode; className?: string }) {
  return <div className={cx('rounded-3xl bg-white shadow-card', className)}>{children}</div>;
}

type Variant = 'accent' | 'dark' | 'white' | 'soft' | 'ghost';
const variants: Record<Variant, string> = {
  accent: 'bg-accent text-white hover:brightness-110',
  dark: 'bg-ink text-white hover:bg-black',
  white: 'bg-white text-ink shadow-[0_1px_3px_rgba(0,0,0,0.1)] hover:bg-[#fafafa]',
  soft: 'bg-line text-accent hover:bg-[#e8e8ec]',
  ghost: 'bg-transparent text-muted-2 hover:bg-black/5',
};

export function Button({
  variant = 'white',
  size = 'md',
  busy,
  icon,
  className,
  children,
  ...rest
}: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: Variant; size?: 'sm' | 'md' | 'lg'; busy?: boolean; icon?: ReactNode }) {
  return (
    <button
      type="button"
      {...rest}
      disabled={rest.disabled || busy}
      className={cx(
        'inline-flex select-none items-center justify-center gap-2 rounded-full font-semibold transition active:scale-[0.97] disabled:opacity-50',
        size === 'sm' ? 'h-9 px-4 text-[13px]' : size === 'lg' ? 'h-[52px] px-7 text-base' : 'h-11 px-5 text-[15px]',
        variants[variant],
        className,
      )}
    >
      {busy ? <Loader2 className="size-4 animate-spin" /> : icon}
      {children}
    </button>
  );
}

export function Cover({ title, palette, size = 'md', className }: { title: string; palette: Palette; size?: 'sm' | 'md' | 'lg' | 'xl'; className?: string }) {
  const text = { sm: 'text-[15px]', md: 'text-[22px]', lg: 'text-[34px]', xl: 'text-[44px] md:text-[56px]' }[size];
  return (
    <div className={cx('relative aspect-square overflow-hidden rounded-2xl shadow-art', className)} style={{ background: palette.bg }}>
      <div className="absolute left-[45%] top-[-30%] aspect-square w-[85%] rounded-full" style={{ background: palette.dot }} />
      {size !== 'sm' && (
        <span className="absolute left-3 top-2.5 text-[10px] font-bold opacity-80" style={{ color: palette.ink }}>
          vibeify
        </span>
      )}
      <span className={cx('tight absolute bottom-3 left-3 right-3 font-extrabold leading-[0.95] hyphens-auto', text)} style={{ color: palette.ink }} lang="de">
        {title}
      </span>
    </div>
  );
}

export function Art({ src, className }: { src?: string; className?: string }) {
  return src ? (
    <img src={src} alt="" loading="lazy" className={cx('shrink-0 rounded-lg bg-line object-cover', className)} />
  ) : (
    <div className={cx('shrink-0 rounded-lg bg-line', className)} />
  );
}

const statusStyle: Record<Status | 'discovery' | 'viral', [string, string]> = {
  forgotten: ['Vergessen', 'bg-accent-soft text-accent-ink'],
  rotation: ['Rotation', 'bg-line text-muted-2'],
  loop: ['Dauerschleife', 'bg-loop-soft text-loop-ink'],
  discovery: ['Neu', 'bg-[#E6F7EF] text-[#137A4F]'],
  viral: ['TikTok', 'bg-viral-soft text-viral'],
};

export function StatusChip({ status, label }: { status: Status | 'discovery' | 'viral'; label?: string }) {
  const [text, style] = statusStyle[status];
  return <span className={cx('whitespace-nowrap rounded-full px-2.5 py-1 text-xs font-semibold', style)}>{label ?? text}</span>;
}

export function FlameButton({ on, onClick, label = 'Als Banger markieren' }: { on: boolean; onClick: () => void; label?: string }) {
  return (
    <button
      type="button"
      aria-label={label}
      aria-pressed={on}
      onClick={onClick}
      className={cx('grid size-10 shrink-0 place-items-center rounded-full transition active:scale-90', on ? 'text-loop' : 'text-[#C7C7CC] hover:text-muted')}
    >
      <Flame className="size-[19px]" fill={on ? 'currentColor' : 'none'} strokeWidth={2} />
    </button>
  );
}

export function Segmented<T extends string>({ value, options, onChange, className }: { value: T; options: { value: T; label: string }[]; onChange: (v: T) => void; className?: string }) {
  return (
    <div className={cx('grid gap-0.5 rounded-xl bg-line p-[3px]', className)} style={{ gridTemplateColumns: `repeat(${options.length}, minmax(0, 1fr))` }}>
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          onClick={() => onChange(o.value)}
          className={cx(
            'h-9 rounded-[9px] px-2 text-[13px] transition',
            o.value === value ? 'bg-white font-semibold text-ink shadow-[0_1px_3px_rgba(0,0,0,0.12)]' : 'font-medium text-muted-2',
          )}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

export function Toggle({ checked, onChange, label }: { checked: boolean; onChange: (v: boolean) => void; label: string }) {
  return (
    <label className="flex cursor-pointer items-center justify-between gap-3 text-sm font-medium">
      {label}
      <button
        type="button"
        role="switch"
        aria-checked={checked}
        onClick={() => onChange(!checked)}
        className={cx('relative h-[26px] w-11 shrink-0 rounded-full transition', checked ? 'bg-go' : 'bg-[#E5E5EA]')}
      >
        <span className={cx('absolute top-0.5 size-[22px] rounded-full bg-white shadow transition-all', checked ? 'left-[20px]' : 'left-0.5')} />
      </button>
    </label>
  );
}

export function Progress({ value, className, color = 'var(--color-accent)' }: { value: number; className?: string; color?: string }) {
  return (
    <div className={cx('h-1.5 overflow-hidden rounded-full bg-line', className)}>
      <div className="h-full rounded-full transition-[width] duration-500" style={{ width: `${Math.round(Math.min(1, Math.max(0, value)) * 100)}%`, background: color }} />
    </div>
  );
}

/** Ladebalken mit Schritt und Restzeit. */
export function LoadingProgress({ p, fallback = 'Startet …', className }: { p: ProgressInfo | null; fallback?: string; className?: string }) {
  return (
    <div className={cx('flex flex-col gap-2', className)} role="status" aria-live="polite">
      <div className="flex items-baseline justify-between gap-3 text-[13px]">
        <span className="font-semibold text-accent">{p?.label ?? fallback}</span>
        <span className="shrink-0 tabular-nums text-muted">{etaText(p)}</span>
      </div>
      <Progress value={p ? Math.max(0.03, p.pct) : 0.03} />
    </div>
  );
}

export function SectionTitle({ children, action }: { children: ReactNode; action?: ReactNode }) {
  return (
    <div className="mb-4 flex items-baseline justify-between gap-4">
      <h2 className="tight-2 text-[22px] font-bold md:text-[30px]">{children}</h2>
      {action}
    </div>
  );
}

export const fmt = (n: number) => n.toLocaleString('de-DE');

export function duration(ms: number) {
  const min = Math.round(ms / 60000);
  return min >= 60 ? `${Math.floor(min / 60)} Std. ${min % 60} Min.` : `${min} Min.`;
}
