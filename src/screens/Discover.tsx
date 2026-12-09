import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  AnimatePresence,
  motion,
  useMotionValue,
  useTransform,
  type PanInfo,
} from "framer-motion";
import { FastForward, Flame, Heart, Play, RotateCcw, X } from "lucide-react";
import { dailySurprise } from "../engine/auto";
import type { Track } from "../engine/types";
import { play, seek } from "../lib/spotify";
import { SKIP_MS, hookStart, learnHook, learnedShift } from "../lib/hook";
import {
  DISCOVER_STAGES,
  discoveries,
  engineInput,
  getState,
  like,
  markGuide,
  markNope,
  saveMix,
  toast,
  toggleBanger,
  type DiscoverMode,
} from "../lib/store";
import { isAiLimit } from "../lib/ai";
import { tracker, type ProgressInfo } from "../lib/progress";
import {
  Button,
  LoadingProgress,
  Segmented,
  Toggle,
  cx,
} from "../components/ui";

type Source = DiscoverMode | "forgotten";
interface Card {
  track: Track;
  why: string;
  kind: "tiktok" | "new" | "similar" | "forgotten";
}
type Verdict = "nope" | "like" | "banger";

const KIND_LABEL: Record<Card["kind"], string> = {
  tiktok: "TikTok-Trend",
  new: "Neu erschienen",
  similar: "Passt zu dir",
  forgotten: "Aus deinen Likes",
};
const KIND_STYLE: Record<Card["kind"], string> = {
  tiktok: "bg-viral-soft text-viral",
  new: "bg-[#E6F7EF] text-[#137A4F]",
  similar: "bg-accent-soft text-accent-ink",
  forgotten: "bg-line text-muted-2",
};

export function Discover() {
  const [source, setSource] = useState<Source>("mixed");
  const [cards, setCards] = useState<Card[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<{ text: string; limit: boolean } | null>(
    null,
  );
  const [progress, setProgress] = useState<ProgressInfo | null>(null);
  const [done, setDone] = useState<{ card: Card; verdict: Verdict }[]>([]);
  const [autoplay, setAutoplay] = useState(false);

  const load = useCallback(async (src: Source, force = false) => {
    setLoading(true);
    setError(null);
    setProgress(null);
    const steps = tracker("discover", DISCOVER_STAGES, setProgress);
    try {
      if (src === "forgotten") {
        const { tracks } = dailySurprise(engineInput(), new Set(), 40);
        setCards(
          tracks.map((t) => ({
            track: t,
            why: `Geliked ${new Date(t.addedAt).getFullYear()}, lange nicht gehört`,
            kind: "forgotten",
          })),
        );
      } else {
        const items = await discoveries(
          src,
          force,
          undefined,
          undefined,
          steps,
        );
        const nope = getState().feedback.nope;
        setCards(
          items
            .filter((d) => !nope[d.track.id])
            .sort(() => Math.random() - 0.5)
            .map((d) => ({ track: d.track, why: d.why, kind: d.kind })),
        );
      }
      steps.done();
    } catch (e) {
      steps.stop();
      setError({ text: (e as Error).message, limit: isAiLimit(e) });
      setCards([]);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load(source);
  }, [source, load]);

  const top = cards[0];
  // Was gerade läuft: Song, Position beim letzten Sprung, Zeitpunkt. Daraus wird die aktuelle Stelle geschätzt.
  const playing = useRef<{
    id: string;
    pos: number;
    at: number;
    skipped: boolean;
  } | null>(null);
  const [playingId, setPlayingId] = useState<string | null>(null);

  /** Spielt ab der geschätzten Hook. Nochmal drücken springt 15 s weiter (Shift: zurück). */
  const preview = useCallback(
    async (card: Card | undefined, dir: 1 | -1 = 1, quiet = false) => {
      if (!card) return;
      const t = card.track;
      const cur = playing.current;
      if (cur?.id === t.id) {
        const now = Math.min(
          cur.pos + (Date.now() - cur.at),
          t.durationMs - 5_000,
        );
        const pos = Math.max(
          0,
          Math.min(now + dir * SKIP_MS, t.durationMs - 5_000),
        );
        if (await seek(pos)) {
          // Nur der erste Sprung pro Song zählt fürs Lernen, sonst überlernt es.
          if (!cur.skipped) learnHook(dir * SKIP_MS);
          playing.current = { id: t.id, pos, at: Date.now(), skipped: true };
        }
        return;
      }
      const pos = hookStart(t.durationMs, learnedShift());
      const ok = await play({ uris: [t.uri], positionMs: pos }).catch(
        () => false,
      );
      if (ok) {
        playing.current = { id: t.id, pos, at: Date.now(), skipped: false };
        setPlayingId(t.id);
      } else if (!quiet)
        toast("Öffne Spotify auf einem Gerät, dann spielt Vibeify dort ab.");
    },
    [],
  );

  useEffect(() => {
    if (autoplay && top) void preview(top, 1, true);
  }, [autoplay, top, preview]);

  const [lastVerdict, setLastVerdict] = useState<Verdict>("like");
  const decide = async (verdict: Verdict) => {
    if (!top) return;
    setLastVerdict(verdict);
    setCards((c) => c.slice(1));
    setDone((d) => [{ card: top, verdict }, ...d]);
    markGuide({ swiped: (getState().auto.guide?.swiped ?? 0) + 1 });
    try {
      if (verdict === "nope") markNope(top.track.id);
      else if (top.kind === "forgotten") {
        if (verdict === "banger" && !getState().feedback.bangers[top.track.id])
          toggleBanger(top.track.id);
      } else {
        await like([top.track]);
        if (verdict === "banger") toggleBanger(top.track.id);
      }
    } catch (e) {
      toast((e as Error).message, { tone: "error" });
    }
  };

  const undo = () => {
    const [last, ...rest] = done;
    if (!last) return;
    setDone(rest);
    setCards((c) => [last.card, ...c]);
    if (last.verdict === "nope") markNope(last.card.track.id, false);
    if (
      last.verdict === "banger" &&
      getState().feedback.bangers[last.card.track.id]
    )
      toggleBanger(last.card.track.id);
  };

  // Tastatur: ← weg, → behalten, ↑ Banger, ↓/Leertaste anspielen (nochmal = 15 s weiter), ⌫ rückgängig.
  const keys = useRef({ decide, undo, preview, top });
  keys.current = { decide, undo, preview, top };
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement | null;
      if (
        e.metaKey ||
        e.ctrlKey ||
        e.altKey ||
        el?.closest('input, textarea, select, [contenteditable="true"]')
      )
        return;
      const k = keys.current;
      const map: Record<string, () => void> = {
        ArrowLeft: () => void k.decide("nope"),
        ArrowRight: () => void k.decide("like"),
        ArrowUp: () => void k.decide("banger"),
        ArrowDown: () => void k.preview(k.top, e.shiftKey ? -1 : 1),
        " ": () => void k.preview(k.top, e.shiftKey ? -1 : 1),
        Backspace: () => k.undo(),
      };
      const fn = map[e.key];
      if (!fn) return;
      // Buttons mit Fokus würden die Leertaste sonst doppelt auslösen; Pfeile würden die Seite scrollen.
      e.preventDefault();
      if (!e.repeat) fn();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const kept = useMemo(
    () => done.filter((d) => d.verdict !== "nope").map((d) => d.card.track),
    [done],
  );

  return (
    <div className="mx-auto max-w-[1160px] px-5 pt-6 md:px-10 md:pt-12 [@media(max-height:820px)]:md:pt-6">
      <div className="flex flex-col gap-2 md:flex-row md:items-end md:justify-between">
        <div>
          <h1 className="tight text-[40px] font-extrabold leading-none md:text-[64px] [@media(max-height:820px)]:md:text-[44px]">
            Entdecken.
          </h1>
          <p className="mt-2 max-w-xl text-[15px] font-medium text-muted md:text-[19px] [@media(max-height:820px)]:hidden">
            Song für Song: rechts behalten, links weg, Flamme für Banger.
          </p>
        </div>
        <div className="w-full md:w-auto md:min-w-[200px]">
          <Toggle
            label="Automatisch anspielen"
            checked={autoplay}
            onChange={setAutoplay}
          />
        </div>
      </div>

      <div className="no-scrollbar -mx-5 mt-6 overflow-x-auto px-5 md:mx-0 md:px-0 [@media(max-height:820px)]:mt-4">
        <Segmented
          className="min-w-[520px] md:max-w-[640px]"
          value={source}
          onChange={setSource}
          options={[
            { value: "mixed", label: "Für dich" },
            { value: "tiktok", label: "TikTok" },
            { value: "new", label: "Neu" },
            { value: "similar", label: "Ähnlich" },
            { value: "forgotten", label: "Vergessene Likes" },
          ]}
        />
      </div>

      <div className="mt-5 grid items-start gap-5 md:mt-6 md:gap-8 lg:grid-cols-[auto_1fr] [@media(max-height:820px)]:mt-4">
        {/* Karte passt sich der Bildschirmhöhe an: Am Handy stehen die Buttons darunter, am Desktop daneben. */}
        <div className="relative mx-auto aspect-[3/4] w-[min(100%,420px,calc((100dvh-440px)*0.75))] min-w-[200px] lg:w-[min(420px,calc((100dvh-340px)*0.75))]">
          {loading ? (
            <div className="absolute inset-0 flex flex-col justify-end gap-3 overflow-hidden rounded-[28px] bg-white p-6 shadow-lift">
              <div className="skeleton absolute inset-x-0 top-0 h-[70%]" />
              {source === "forgotten" ? (
                <span className="relative text-sm font-semibold text-accent">
                  Suche Vergessenes …
                </span>
              ) : (
                <LoadingProgress
                  p={progress}
                  fallback="Trends und Neuerscheinungen sammeln …"
                  className="relative"
                />
              )}
            </div>
          ) : error ? (
            error.limit ? (
              <EmptyCard
                title="KI macht Pause."
                text="Das kostenlose KI-Tageslimit ist für heute verbraucht. Morgen früh gibt es wieder neue Vorschläge. Bis dahin: deine vergessenen Likes."
                action={() => setSource("forgotten")}
                actionLabel="Vergessene Likes zeigen"
              />
            ) : (
              <EmptyCard
                title="Das hat nicht geklappt."
                text={error.text}
                action={() => load(source, true)}
                actionLabel="Nochmal"
              />
            )
          ) : !top ? (
            <EmptyCard
              title="Alles durch."
              text={
                source === "forgotten"
                  ? "Wechsel oben die Quelle oder hol dir neue Vorschläge."
                  : "Neue Vorschläge holen? Vibeify sammelt dann frisch."
              }
              action={() => load(source, true)}
              actionLabel="Neue Vorschläge"
            />
          ) : (
            <AnimatePresence initial={false} custom={lastVerdict}>
              {cards
                .slice(0, 3)
                .reverse()
                .map((c, i, arr) => (
                  <SwipeCard
                    key={c.track.id}
                    card={c}
                    depth={arr.length - 1 - i}
                    onDecide={decide}
                    custom={lastVerdict}
                  />
                ))}
            </AnimatePresence>
          )}
        </div>

        <div className="flex flex-col gap-6">
          <div className="flex items-center justify-center gap-4 lg:justify-start">
            <RoundButton
              label="Weg"
              hint="←"
              onClick={() => decide("nope")}
              disabled={!top}
              className="text-muted-2"
            >
              <X className="size-7" strokeWidth={2.4} />
            </RoundButton>
            <RoundButton
              label={
                playingId === top?.track.id
                  ? "15 s weiter"
                  : "Ab der besten Stelle anspielen"
              }
              hint="↓"
              onClick={() => void preview(top)}
              disabled={!top}
              small
              className="text-accent"
            >
              {playingId === top?.track.id ? (
                <FastForward className="size-5" fill="currentColor" />
              ) : (
                <Play className="size-5" fill="currentColor" />
              )}
            </RoundButton>
            <RoundButton
              label="Banger"
              hint="↑"
              onClick={() => decide("banger")}
              disabled={!top}
              className="text-loop"
            >
              <Flame className="size-7" fill="currentColor" />
            </RoundButton>
            <RoundButton
              label="Behalten"
              hint="→"
              onClick={() => decide("like")}
              disabled={!top}
              className="text-[#1FA971]"
            >
              <Heart className="size-7" fill="currentColor" />
            </RoundButton>
            <RoundButton
              label="Rückgängig"
              hint="⌫"
              onClick={undo}
              disabled={!done.length}
              small
              className="text-muted"
            >
              <RotateCcw className="size-5" />
            </RoundButton>
          </div>

          <div className="grid gap-2 rounded-3xl bg-white p-5 text-sm leading-relaxed shadow-card sm:grid-cols-2">
            <p className="flex gap-2.5">
              <Heart
                className="mt-0.5 size-4 shrink-0 text-[#1FA971]"
                fill="currentColor"
              />
              <span>
                <b>Behalten:</b>{" "}
                <span className="text-muted">
                  Der Song kommt in deine Likes.
                </span>
              </span>
            </p>
            <p className="flex gap-2.5">
              <Flame
                className="mt-0.5 size-4 shrink-0 text-loop"
                fill="currentColor"
              />
              <span>
                <b>Banger:</b>{" "}
                <span className="text-muted">
                  Auch in die Likes, und Vibeify spielt ihn in Gym-, Party- und
                  Banger-Mixen und im Monatsmix öfter.
                </span>
              </span>
            </p>
            <p className="flex gap-2.5 sm:col-span-2">
              <Play
                className="mt-0.5 size-4 shrink-0 text-accent"
                fill="currentColor"
              />
              <span className="text-muted">
                Anspielen startet ungefähr am Refrain. Nochmal drücken springt
                15 s weiter, Vibeify merkt sich, wann es bei dir losgehen soll.
                <span className="hidden [@media(hover:hover)]:inline">
                  {" "}
                  Tastatur: ← weg, → behalten, ↑ Banger, ↓ anspielen, ⌫ zurück.
                </span>
              </span>
            </p>
          </div>

          <div className="rounded-3xl bg-white p-6 shadow-card">
            <div className="flex items-baseline justify-between gap-3">
              <h2 className="tight-2 text-xl font-bold">Behalten</h2>
              <span className="text-sm text-muted">{kept.length} Songs</span>
            </div>
            {kept.length ? (
              <>
                <ul className="mt-3 flex max-h-[300px] flex-col gap-1 overflow-y-auto">
                  {kept.map((t) => (
                    <li key={t.id} className="flex items-center gap-3 py-1.5">
                      <img
                        src={t.album.image}
                        alt=""
                        className="size-10 rounded-md object-cover"
                      />
                      <div className="min-w-0">
                        <div className="truncate text-sm font-semibold">
                          {t.name}
                        </div>
                        <div className="truncate text-[13px] text-muted">
                          {t.artists.map((a) => a.name).join(", ")}
                        </div>
                      </div>
                    </li>
                  ))}
                </ul>
                <Button
                  variant="dark"
                  className="mt-4 w-full"
                  onClick={async () => {
                    const name = `Funde ${new Date().toLocaleDateString("de-DE", { day: "numeric", month: "short" })}`;
                    try {
                      const saved = await saveMix({
                        key: "finds",
                        intent: {
                          name,
                          description: "Beim Swipen in Vibeify gefunden.",
                          energy: [1, 5],
                          genres: [],
                          scenes: [],
                          moods: [],
                          loopShare: 0,
                          discoveryShare: 0,
                          length: kept.length,
                          curve: "flat",
                        },
                        picks: kept.map((t) => ({
                          track: t,
                          status: "forgotten",
                          score: 1,
                          source: "discovery",
                        })),
                        palette: {
                          bg: "#1FA971",
                          dot: "#4FD39B",
                          ink: "#FFFFFF",
                        },
                        cover: name,
                      });
                      toast(`„${name}“ ist in deinem Spotify.`, {
                        href: saved.url,
                      });
                    } catch (e) {
                      toast((e as Error).message, { tone: "error" });
                    }
                  }}
                >
                  Als Playlist speichern
                </Button>
              </>
            ) : (
              <p className="mt-2 text-sm leading-relaxed text-muted">
                Neue Songs, die du behältst, landen direkt in deinen Likes. Bei
                vergessenen Likes merkt sich Vibeify nur, was Banger ist und was
                weg kann.
              </p>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

const exitTo = (v: Verdict) => ({
  x: v === "nope" ? -520 : v === "like" ? 520 : 0,
  y: v === "banger" ? -560 : 0,
  opacity: 0,
  transition: { duration: 0.28 },
});

function SwipeCard({
  card,
  depth,
  onDecide,
  custom,
}: {
  card: Card;
  depth: number;
  onDecide: (v: Verdict) => void;
  custom: Verdict;
}) {
  const x = useMotionValue(0);
  const y = useMotionValue(0);
  const rotate = useTransform(x, [-220, 220], [-14, 14]);
  const likeOpacity = useTransform(x, [30, 120], [0, 1]);
  const nopeOpacity = useTransform(x, [-120, -30], [1, 0]);
  const bangerOpacity = useTransform(y, [-120, -30], [1, 0]);
  const isTop = depth === 0;

  const onDragEnd = (_: unknown, info: PanInfo) => {
    if (info.offset.y < -110 && Math.abs(info.offset.x) < 120)
      onDecide("banger");
    else if (info.offset.x > 110 || info.velocity.x > 600) onDecide("like");
    else if (info.offset.x < -110 || info.velocity.x < -600) onDecide("nope");
  };

  const t = card.track;
  return (
    <motion.div
      className={cx(
        "absolute inset-0 overflow-hidden rounded-[28px] bg-white shadow-lift",
        isTop ? "cursor-grab active:cursor-grabbing" : "pointer-events-none",
      )}
      style={{
        x: isTop ? x : 0,
        y: isTop ? y : 0,
        rotate: isTop ? rotate : 0,
        zIndex: 10 - depth,
      }}
      initial={{ scale: 0.92, opacity: 0, y: 20 }}
      animate={{ scale: 1 - depth * 0.04, opacity: 1, y: depth * 14 }}
      custom={custom}
      variants={{ exit: exitTo }}
      exit="exit"
      drag={isTop}
      dragSnapToOrigin
      dragElastic={0.9}
      onDragEnd={onDragEnd}
    >
      {t.album.imageLarge || t.album.image ? (
        <img
          src={t.album.imageLarge ?? t.album.image}
          alt=""
          draggable={false}
          className="h-[72%] w-full select-none object-cover"
        />
      ) : (
        <div className="h-[72%] w-full bg-line" />
      )}
      <div className="flex flex-col gap-1.5 p-5">
        <span
          className={cx(
            "self-start rounded-full px-2.5 py-1 text-xs font-semibold",
            KIND_STYLE[card.kind],
          )}
        >
          {KIND_LABEL[card.kind]}
        </span>
        <span className="tight-2 truncate text-2xl font-bold">{t.name}</span>
        <span className="truncate text-[15px] text-muted">
          {t.artists.map((a) => a.name).join(", ")} · {card.why}
        </span>
      </div>
      {isTop && (
        <>
          <motion.span
            style={{ opacity: likeOpacity }}
            className="absolute left-5 top-5 rotate-[-10deg] rounded-xl border-[3px] border-[#1FA971] px-3 py-1 text-xl font-extrabold text-[#1FA971]"
          >
            BEHALTEN
          </motion.span>
          <motion.span
            style={{ opacity: nopeOpacity }}
            className="absolute right-5 top-5 rotate-[10deg] rounded-xl border-[3px] border-muted-2 px-3 py-1 text-xl font-extrabold text-muted-2"
          >
            WEG
          </motion.span>
          <motion.span
            style={{ opacity: bangerOpacity }}
            className="absolute inset-x-0 top-[30%] mx-auto w-max rounded-xl border-[3px] border-loop px-3 py-1 text-xl font-extrabold text-loop"
          >
            BANGER
          </motion.span>
        </>
      )}
    </motion.div>
  );
}

function RoundButton({
  label,
  hint,
  onClick,
  disabled,
  small,
  className,
  children,
}: {
  label: string;
  hint?: string;
  onClick: () => void;
  disabled?: boolean;
  small?: boolean;
  className?: string;
  children: React.ReactNode;
}) {
  return (
    <span className="flex flex-col items-center gap-1.5">
      <button
        type="button"
        aria-label={label}
        title={label}
        onClick={onClick}
        disabled={disabled}
        className={cx(
          "grid place-items-center rounded-full bg-white shadow-lift transition active:scale-90 disabled:opacity-40",
          small ? "size-12" : "size-16",
          className,
        )}
      >
        {children}
      </button>
      {hint && (
        <kbd className="hidden rounded-md bg-line px-1.5 py-0.5 font-sans text-[11px] font-semibold text-muted [@media(hover:hover)]:block">
          {hint}
        </kbd>
      )}
    </span>
  );
}

function EmptyCard({
  title,
  text,
  action,
  actionLabel,
}: {
  title: string;
  text: string;
  action: () => void;
  actionLabel: string;
}) {
  return (
    <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 rounded-[28px] bg-white p-8 text-center shadow-card">
      <span className="tight-2 text-2xl font-bold">{title}</span>
      <span className="text-muted">{text}</span>
      <Button variant="dark" className="mt-3" onClick={action}>
        {actionLabel}
      </Button>
    </div>
  );
}
