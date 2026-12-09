import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { ArrowRight, Check, Play, Sparkles } from 'lucide-react';
import { DAILY_LENGTH, PRESETS, presetForPlaylistName } from '../engine/presets';
import { play } from '../lib/spotify';
import { go, href } from '../lib/router';
import {
  DAILY_PALETTE,
  byLastPlayed,
  currentMonthName,
  lastPlayedText,
  disableAutomation,
  enableAutomation,
  currentMonthPlaylist,
  ensureDaily,
  ensureMonthly,
  libraryPulse,
  markGuide,
  paletteFor,
  playlistHealth,
  toast,
  useStore,
  type PlaylistHealth,
} from '../lib/store';
import { Button, Card, Cover, Progress, SectionTitle, cx, fmt } from '../components/ui';
import { CorePlaylists } from '../components/CorePlaylists';

export function Start() {
  const library = useStore((s) => s.library);
  const signals = useStore((s) => s.signals);
  const auto = useStore((s) => s.auto);
  const playlists = useStore((s) => s.playlists);
  const me = useStore((s) => s.me);
  const p = useMemo(() => libraryPulse(), [library, signals]);
  const [prompt, setPrompt] = useState('');
  const [busyDaily, setBusyDaily] = useState(false);
  const [busyMonthly, setBusyMonthly] = useState(false);
  const monthly = currentMonthPlaylist();
  // Echte Spotify-Cover zeigen, sobald es die Playlists gibt – so sieht die App aus wie Spotify.
  const dailyImage = playlists.find((pl) => pl.id === auto.dailyPlaylistId)?.image;
  const monthlyImage = playlists.find((pl) => pl.id === monthly?.id)?.image;

  const playPlaylist = async (id?: string) => {
    if (!id) return;
    const ok = await play({ contextUri: `spotify:playlist:${id}` }).catch(() => false);
    if (!ok) window.open(`https://open.spotify.com/playlist/${id}`, '_blank');
  };

  return (
    <div className="mx-auto flex max-w-[1160px] flex-col gap-12 px-5 pt-8 md:gap-14 md:px-10 md:pt-14">
      <header className="flex flex-col items-center gap-4 text-center">
        <span className="text-[13px] font-semibold text-accent">
          {fmt(p.total)} Lieblingssongs{me ? ` · Hey ${me.name.split(' ')[0]}` : ''}
        </span>
        <h1 className="tight text-[44px] font-extrabold leading-none md:text-[76px]">Hör wieder hin.</h1>
        <p className="max-w-[620px] text-[17px] font-medium leading-snug text-muted md:text-[21px]">
          {fmt(p.forgotten)} deiner Likes laufen gerade nie. Vibeify holt sie zurück.
        </p>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (prompt.trim()) go(`/mix/custom?q=${encodeURIComponent(prompt.trim())}`);
          }}
          className="mt-3 flex w-full max-w-[720px] items-center gap-2.5 rounded-[20px] bg-white py-2 pl-5 pr-2 shadow-lift"
        >
          <Sparkles className="size-5 shrink-0 text-accent" />
          <label htmlFor="vibe" className="sr-only">
            Mix beschreiben
          </label>
          <input
            id="vibe"
            value={prompt}
            onChange={(e) => setPrompt(e.target.value)}
            placeholder="Beine-Tag, aggressiv, Deutschrap und Phonk"
            className="min-w-0 flex-1 bg-transparent py-2.5 text-[17px] outline-none placeholder:text-faint"
          />
          <Button type="submit" variant="dark" className="rounded-[14px] max-md:size-11 max-md:px-0" aria-label="Mix erstellen">
            <span className="max-md:hidden">Mix erstellen</span>
            <ArrowRight className="size-5 md:hidden" />
          </Button>
        </form>
      </header>

      <Guide />

      <section aria-label="Für heute" className="grid gap-5 lg:grid-cols-3">
        <Card className="flex flex-col gap-6 p-5 sm:flex-row sm:items-center md:p-7 lg:col-span-2">
          {dailyImage ? (
            <img src={dailyImage} alt="" className="aspect-square w-full max-w-[240px] shrink-0 rounded-2xl object-cover shadow-[0_16px_40px_rgba(61,90,254,0.35)]" />
          ) : (
            <Cover title="Tägliche Überraschung" palette={DAILY_PALETTE} size="lg" className="w-full max-w-[240px] shrink-0 shadow-[0_16px_40px_rgba(61,90,254,0.35)]" />
          )}
          <div className="flex flex-col gap-2.5">
            <span className="text-[13px] font-semibold uppercase tracking-wider text-muted">Für heute</span>
            <span className="tight-2 text-[28px] font-bold leading-tight md:text-[34px]">{DAILY_LENGTH} Songs, die du fast vergessen hättest.</span>
            <span className="text-base leading-snug text-muted">Jeden Tag neu. Keiner kommt doppelt, bis alle einmal dran waren.</span>
            <div className="mt-2 flex flex-wrap gap-2">
              {auto.dailyPlaylistId ? (
                <Button variant="accent" icon={<Play className="size-3.5" fill="currentColor" />} onClick={() => playPlaylist(auto.dailyPlaylistId)}>
                  Abspielen
                </Button>
              ) : null}
              <Button
                variant={auto.dailyPlaylistId ? 'white' : 'accent'}
                busy={busyDaily}
                onClick={async () => {
                  setBusyDaily(true);
                  try {
                    await ensureDaily(true);
                    toast('Neue Überraschung ist in deiner Playlist „Tägliche Überraschung“.');
                  } catch (e) {
                    toast((e as Error).message, { tone: 'error' });
                  } finally {
                    setBusyDaily(false);
                  }
                }}
              >
                {auto.dailyPlaylistId ? 'Neu würfeln' : 'Jetzt erstellen'}
              </Button>
            </div>
          </div>
        </Card>
        <Card className="flex flex-col gap-5 p-7">
          <span className="text-[13px] font-semibold uppercase tracking-wider text-muted">Deine Library</span>
          <div className="flex h-2.5 gap-[3px]">
            <div className="rounded-full bg-loop" style={{ flex: p.loop || 0.01 }} />
            <div className="rounded-full bg-[#D2D2D7]" style={{ flex: p.rotation || 0.01 }} />
            <div className="rounded-full bg-accent" style={{ flex: p.forgotten || 0.01 }} />
          </div>
          <dl className="flex flex-col gap-3.5">
            <Stat label="Vergessen" value={p.forgotten} className="text-accent" />
            <Stat label="In Rotation" value={p.rotation} />
            <Stat label="Dauerschleife" value={p.loop} className="text-loop-ink" />
          </dl>
        </Card>
      </section>

      <section aria-label="Monats-Playlist">
        <Card className="flex flex-col gap-5 p-5 sm:flex-row sm:items-center md:p-7">
          {monthlyImage ? (
            <img src={monthlyImage} alt="" className="aspect-square w-32 shrink-0 rounded-2xl object-cover shadow-art md:w-40" />
          ) : (
            <Cover title={currentMonthName()} palette={paletteFor(currentMonthName())} size="md" className="w-32 shrink-0 md:w-40" />
          )}
          <div className="flex flex-1 flex-col gap-1.5">
            <span className="text-[13px] font-semibold uppercase tracking-wider text-muted">Deine Monats-Playlist</span>
            <span className="tight-2 text-2xl font-bold">{currentMonthName()}</span>
            <span className="max-w-xl text-[15px] leading-snug text-muted">
              Deine Banger aus den letzten Wochen, vergessene Perlen und viel Neues: TikTok-Trends, Neuerscheinungen und Künstler, die zu dir passen. Entsteht automatisch am Monatsanfang.
            </span>
          </div>
          {monthly ? (
            <Button variant="accent" icon={<Play className="size-3.5" fill="currentColor" />} onClick={() => playPlaylist(monthly.id)}>
              Abspielen
            </Button>
          ) : (
            <Button
              variant="dark"
              busy={busyMonthly}
              onClick={async () => {
                setBusyMonthly(true);
                try {
                  await ensureMonthly(true);
                } catch (e) {
                  toast((e as Error).message, { tone: 'error' });
                } finally {
                  setBusyMonthly(false);
                }
              }}
            >
              Jetzt erstellen
            </Button>
          )}
        </Card>
      </section>

      <CorePlaylists />

      <section aria-labelledby="mixe">
        <SectionTitle action={<a href={href('/mixe')} className="text-[15px] font-medium text-accent">Alle anzeigen</a>}>
          <span id="mixe">Deine Mixe</span>
        </SectionTitle>
        <div className="no-scrollbar -mx-5 flex gap-4 overflow-x-auto px-5 md:mx-0 md:grid md:grid-cols-5 md:gap-5 md:overflow-visible md:px-0">
          {PRESETS.slice(0, 5).map((m) => (
            <a key={m.id} href={href(`/mix/${m.id}`)} className="flex w-[150px] shrink-0 flex-col gap-2 md:w-auto">
              <Cover title={m.cover} palette={m.palette} />
              <span className="pt-1 text-sm font-semibold">{m.title}</span>
              <span className="text-[13px] leading-snug text-muted">{m.blurb}</span>
            </a>
          ))}
        </div>
      </section>

      <FreshAir playlists={playlists} meId={me?.id} />
      <Automation />
    </div>
  );
}

/** Geführter Einstieg: was als Nächstes sinnvoll ist, mit Häkchen für Erledigtes. */
function Guide() {
  const guide = useStore((s) => s.auto.guide);
  const automation = useStore((s) => s.automation);
  const saved = useStore((s) => s.saved.length);
  const playlists = useStore((s) => s.playlists);
  const plays = useStore((s) => s.playlistPlays);
  const me = useStore((s) => s.me);
  const [busy, setBusy] = useState(false);
  const favorite = useMemo(() => byLastPlayed(playlists.filter((p) => p.ownerId === me?.id && p.total >= 8 && !/vibeify|überraschung/i.test(p.name)), plays)[0], [playlists, plays, me]);
  if (guide?.dismissed) return null;

  const swiped = guide?.swiped ?? 0;
  const steps: { done: boolean; title: string; text: string; action: ReactNode }[] = [
    ...(automation.loaded && automation.available
      ? [
          {
            done: automation.enabled,
            title: 'Automatik einschalten',
            text: 'Dann erneuert Vibeify deine Playlists jeden Morgen – auch wenn die App zu ist.',
            action: (
              <Button
                variant="dark"
                busy={busy}
                onClick={async () => {
                  setBusy(true);
                  try {
                    await enableAutomation();
                  } catch (e) {
                    toast((e as Error).message, { tone: 'error' });
                  }
                  setBusy(false);
                }}
              >
                Einschalten
              </Button>
            ),
          },
        ]
      : []),
    {
      done: swiped >= 10,
      title: '10 Songs in Entdecken bewerten',
      text: swiped ? `${Math.min(swiped, 10)} von 10. Jeder Swipe macht die Vorschläge genauer.` : 'Rechts behalten, links weg, Flamme für Banger. So lernt Vibeify deinen Geschmack.',
      action: <GuideLink to="/entdecken">Entdecken</GuideLink>,
    },
    {
      done: !!guide?.extended,
      title: favorite ? `„${favorite.name}“ erweitern` : 'Eine Lieblings-Playlist erweitern',
      text: 'Neue Songs im selben Vibe. Was nicht passt, sortierst du aus – Vibeify lernt daraus.',
      action: <GuideLink to={favorite ? `/playlist/${favorite.id}` : '/playlists'}>Erweitern</GuideLink>,
    },
    {
      done: !!guide?.cleaned,
      title: 'Likes aufräumen',
      text: 'Doppelte Versionen und nicht mehr verfügbare Songs finden. Nichts wird ohne deine Bestätigung entfernt.',
      action: <GuideLink to="/aufraeumen">Aufräumen</GuideLink>,
    },
    {
      done: saved > 0,
      title: 'Einen Mix speichern',
      text: 'Länge einstellen, Feinschliff, als Playlist in Spotify speichern.',
      action: <GuideLink to="/mixe">Mixe</GuideLink>,
    },
  ];
  const doneCount = steps.filter((x) => x.done).length;
  if (doneCount === steps.length) return null;
  const next = steps.findIndex((x) => !x.done);

  return (
    <section aria-labelledby="guide">
      <Card className="p-5 md:p-7">
        <div className="flex items-baseline justify-between gap-4">
          <div>
            <span className="text-[13px] font-semibold uppercase tracking-wider text-muted">
              {doneCount} von {steps.length} erledigt
            </span>
            <h2 id="guide" className="tight-2 mt-1 text-2xl font-bold md:text-[30px]">
              Was jetzt?
            </h2>
          </div>
          <button type="button" className="text-[13px] font-medium text-muted hover:text-ink" onClick={() => markGuide({ dismissed: true })}>
            Ausblenden
          </button>
        </div>
        <Progress value={doneCount / steps.length} className="mt-4" />
        <ol className="mt-4 divide-y divide-line">
          {steps.map((x, i) => (
            <li key={x.title} className="flex flex-wrap items-center gap-x-4 gap-y-3 py-4">
              <span
                aria-hidden="true"
                className={cx(
                  'flex size-8 shrink-0 items-center justify-center rounded-full text-sm font-bold',
                  x.done ? 'bg-go text-white' : i === next ? 'bg-accent text-white' : 'bg-line text-muted-2',
                )}
              >
                {x.done ? <Check className="size-4" strokeWidth={3} /> : i + 1}
              </span>
              <div className="min-w-[200px] flex-1">
                <p className={cx('text-[16px] font-semibold', x.done && 'text-muted line-through decoration-1')}>
                  {x.title}
                  {x.done && <span className="sr-only"> (erledigt)</span>}
                </p>
                {!x.done && <p className="mt-0.5 text-[14px] leading-snug text-muted">{x.text}</p>}
              </div>
              {!x.done && <div className="shrink-0">{x.action}</div>}
            </li>
          ))}
        </ol>
      </Card>
    </section>
  );
}

function GuideLink({ to, children }: { to: string; children: ReactNode }) {
  return (
    <a href={href(to)} className="inline-flex min-h-10 items-center rounded-full bg-line px-5 text-sm font-semibold text-accent transition hover:bg-accent-soft">
      {children}
    </a>
  );
}

function Stat({ label, value, className }: { label: string; value: number; className?: string }) {
  return (
    <div className="flex items-baseline justify-between">
      <dt className="text-muted-2">{label}</dt>
      <dd className={`tight-2 text-[30px] font-bold ${className ?? ''}`}>{fmt(value)}</dd>
    </div>
  );
}

function FreshAir({ playlists, meId }: { playlists: { id: string; name: string; ownerId: string; image?: string; total: number }[]; meId?: string }) {
  const [health, setHealth] = useState<PlaylistHealth[] | null>(null);
  const plays = useStore((s) => s.playlistPlays);
  const auto = useStore((s) => s.auto);
  // Die zuletzt gehörten eigenen Playlists (ohne Vibeify-eigene), in dieser Reihenfolge.
  const candidates = useMemo(() => {
    const ownAuto = new Set([auto.dailyPlaylistId, ...Object.values(auto.monthly).map((m) => m.id)]);
    return byLastPlayed(playlists.filter((p) => p.ownerId === meId && p.total >= 8 && !ownAuto.has(p.id) && !/vibeify|überraschung/i.test(p.name)), plays).slice(0, 4);
  }, [playlists, meId, plays, auto.dailyPlaylistId, auto.monthly]);
  useEffect(() => {
    if (!candidates.length) return;
    let alive = true;
    Promise.all(candidates.map((p) => playlistHealth(p).catch(() => null))).then((h) => {
      if (alive) setHealth(h.filter(Boolean) as PlaylistHealth[]);
    });
    return () => {
      alive = false;
    };
  }, [candidates]);
  if (!candidates.length) return null;
  return (
    <section aria-labelledby="frisch">
      <SectionTitle>
        <span id="frisch">Zuletzt gehört</span>
      </SectionTitle>
      <Card className="px-5 py-1.5 md:px-6">
        {(health ?? candidates.map((p) => null as PlaylistHealth | null)).map((h, i) => (
          <div key={h?.playlist.id ?? i} className="flex flex-wrap items-center gap-4 border-b border-line py-4 last:border-0 md:gap-5">
            {h?.playlist.image ? <img src={h.playlist.image} alt="" className="size-[52px] rounded-[10px] object-cover" /> : <div className="skeleton size-[52px] rounded-[10px]" />}
            <div className="flex min-w-[200px] flex-1 flex-col gap-2">
              <div className="flex justify-between gap-3">
                <span className="text-[17px] font-semibold">{h?.playlist.name ?? candidates[i].name}</span>
                {h && <span className="text-[13px] font-semibold text-loop-ink">{Math.round(h.loopShare * 100)} % Dauerschleife</span>}
              </div>
              {plays[h?.playlist.id ?? candidates[i].id] && <span className="-mt-1 text-[13px] text-muted">{lastPlayedText(plays[h?.playlist.id ?? candidates[i].id])}</span>}
              <Progress value={h?.loopShare ?? 0} color="var(--color-loop)" />
            </div>
            <a href={href(`/playlist/${h?.playlist.id ?? candidates[i].id}`)} className="rounded-full bg-line px-5 py-2.5 text-sm font-semibold text-accent">
              {presetForPlaylistName(h?.playlist.name ?? candidates[i].name) ? 'Auffrischen' : 'Erweitern'}
            </a>
          </div>
        ))}
      </Card>
    </section>
  );
}

function Automation() {
  const a = useStore((s) => s.automation);
  const [busy, setBusy] = useState(false);
  if (!a.loaded || !a.available) return null;
  const last = a.lastRun;
  return (
    <section aria-label="Automatik">
      <Card className="flex flex-col gap-4 p-6 md:flex-row md:items-center md:justify-between md:p-7">
        <div className="max-w-xl">
          <span className="text-[13px] font-semibold uppercase tracking-wider text-muted">Automatik im Hintergrund</span>
          <p className="mt-1.5 text-[15px] leading-relaxed text-muted-2">
            {a.enabled
              ? 'An. Jeden Morgen gegen 6 Uhr erneuert Vibeify deine Tägliche Überraschung, am Monatsanfang kommt die Monats-Playlist, deine festen Playlists frischt sie jede Woche auf. Auch wenn die App zu ist.'
              : 'Aus. Playlists werden nur erneuert, wenn du Vibeify öffnest. Einschalten braucht eine zweite, eigene Spotify-Freigabe für den Server.'}
          </p>
          {a.enabled && last && (
            <p className={`mt-1 text-[13px] ${last.ok ? 'text-muted' : 'text-loop-ink'}`}>
              Letzter Lauf {new Date(last.at).toLocaleString('de-DE', { dateStyle: 'short', timeStyle: 'short' })}: {last.result}
            </p>
          )}
        </div>
        <Button
          variant={a.enabled ? 'soft' : 'dark'}
          busy={busy}
          onClick={async () => {
            setBusy(true);
            try {
              if (a.enabled) await disableAutomation();
              else await enableAutomation();
            } catch (e) {
              toast((e as Error).message, { tone: 'error' });
              setBusy(false);
            }
            setBusy(false);
          }}
        >
          {a.enabled ? 'Ausschalten' : 'Einschalten'}
        </Button>
      </Card>
    </section>
  );
}
